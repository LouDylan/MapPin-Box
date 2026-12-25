#!/usr/bin/env python3
"""Desktop pairing assistant. Only an allowlisted local UI can drive the USB worker."""
import asyncio
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import logging
import multiprocessing
import os
from pathlib import Path
import queue
import re
import secrets
import sys
import threading
import time
import webbrowser


def _configure_streams():
    # The packaged spawn child receives --multiprocessing-fork instead of --self-test.
    diagnostics = os.environ.get("MAPINBOX_PAIRING_SELF_TEST") == "1" and (
        sys.argv[1:] == ["--self-test"] or sys.argv[1:2] == ["--multiprocessing-fork"])
    if not diagnostics:
        os.environ.pop("MAPINBOX_PAIRING_SELF_TEST", None)
        logging.disable()
    if sys.stdin is None:
        sys.stdin = open(os.devnull, "r")
    if not diagnostics or sys.stdout is None:
        sys.stdout = open(os.devnull, "w")
    if not diagnostics or sys.stderr is None:
        sys.stderr = open(os.devnull, "w")
    if diagnostics:
        print("Pairing self-test is importing dependencies.", file=sys.stderr, flush=True)


if __name__ in ("__main__", "__mp_main__"):
    os.umask(0o077)
    os.environ.pop("USBMUXD_SOCKET_ADDRESS", None)
    _configure_streams()

from pymobiledevice3.services.amfi import AmfiService
import configure_iphone as setup
import phones
from provision_board import pairing_bundle
import usb_provision as usb

ASSETS = {"/": ("index.html", "text/html"), "/pairing.js": ("pairing.js", "text/javascript"),
          "/pairing.css": ("pairing.css", "text/css")}
IDLE = 15 * 60
PREPARE_TIMEOUT = 360
SERVICE_STAGES = ("services", "image", "wireless", "phonePairing", "locationCheck", "records")
ACTIONS = {"connect": ("start", "repair"), "verified": ("prepare",), "developer": ("retry", "reveal"),
           "ready": ("write",)}


class Changed(Exception):
    """The current USB selection no longer matches the one the user confirmed."""


def _service_worker(udid, repair_only, sender):
    """Spawn receives arguments over its private pipe, never on the command line."""
    with sender:
        if udid is None:  # Packaged self-test, no USB access.
            print("Pairing self-test worker is ready.", file=sys.stderr, flush=True)
            sender.send_bytes(b"services")
            return
        if not isinstance(udid, str) or not re.fullmatch(r"[0-9a-fA-F-]{16,64}", udid) or type(repair_only) is not bool:
            raise SystemExit(1)
        try:
            with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
                runner.run(setup.prepare_identity(udid, repair_only=repair_only,
                                                  progress=lambda stage: sender.send_bytes(stage.encode("ascii"))))
        except setup.DifferentPhone:
            raise SystemExit(2) from None
        except Exception:
            raise SystemExit(1) from None


async def prepare_services(udid, *, repair_only, progress):
    # The library performs blocking image downloads and TSS requests inside
    # coroutines. Keep those calls off the supervising event loop entirely.
    context = multiprocessing.get_context("spawn")
    receiver, sender = context.Pipe(duplex=False)
    with receiver, sender:
        process = context.Process(target=_service_worker, args=(udid, repair_only, sender), daemon=True)
        process.start()
        sender.close()
        try:
            while True:
                # Check liveness first so even the last message sent before exit is drained.
                alive = process.is_alive()
                try:
                    message = receiver.recv_bytes(32) if receiver.poll() else None
                except EOFError:
                    break
                except OSError as error:
                    if getattr(error, "winerror", None) != 109:  # Windows ERROR_BROKEN_PIPE
                        raise
                    break
                if message is None:
                    if not alive:
                        break
                    await asyncio.sleep(0.1)
                    continue
                stage = message.decode("ascii")
                if stage not in SERVICE_STAGES:
                    raise RuntimeError()
                progress(stage)
            while process.is_alive():
                await asyncio.sleep(0.1)
            if process.exitcode == 2:
                raise Changed
            if process.exitcode != 0:
                raise RuntimeError()
        finally:
            if process.is_alive():
                process.terminate()
                process.join(1)
            if process.is_alive():
                process.kill()
            process.join()
            process.close()


async def inventory():
    ports = tuple(usb.list_board_ports())
    try:
        devices = await asyncio.wait_for(phones.usb_phones(), 5)
        return tuple(d.serial for d in devices), ports
    except Exception:
        return None, ports


class Session:
    def __init__(self):
        self.lock = threading.Lock()
        self.jobs = queue.Queue()
        self.active = None
        self.stopped = threading.Event()
        self.last_action = time.monotonic()
        self.selection = None
        self.board = None
        self.repair = False
        self.state = dict(stage="connect", revision=0, busy=False, phones=0, ports=0,
                          windows=sys.platform == "win32")

    def snapshot(self):
        with self.lock:
            return self.state.copy()

    def update(self, stage, **fields):
        with self.lock:
            self.state.update(stage=stage, **fields)

    def submit(self, data):
        if not isinstance(data, dict):
            return False
        action = data.get("action")
        keys = {"action", "revision"}
        if action == "write":
            keys.add("authorize")
            if "restored" in data:
                keys.add("restored")
            if data.get("authorize") is not True:
                return False
        if data.keys() != keys or type(data["revision"]) is not int:
            return False
        with self.lock:
            s = self.state
            if self.stopped.is_set() or data["revision"] != s["revision"]:
                return False
            if s["busy"]:
                if action != "cancel" or not self.active or s["stage"] not in ("trust", *SERVICE_STAGES):
                    return False
                s.update(stage="cancelling", revision=s["revision"] + 1)
                self.active.get_loop().call_soon_threadsafe(self.active.cancel)
                return True
            if action == "write" and s.get("paired") is not False and data.get("restored") is not True:
                return False
            if action == "exit":
                self.stopped.set()
                return True
            if action != "reset" and action not in ACTIONS.get(s["stage"], ()):
                return False
            if action in ("start", "repair") and (s["phones"] != 1 or (action == "start" and s["ports"] != 1)):
                return False
            self.last_action = time.monotonic()
            s.update(busy=True, revision=s["revision"] + 1)
            self.jobs.put(action)
            return True

    async def scan(self):
        devices, ports = await inventory()
        with self.lock:
            if not self.state["busy"] and (devices, ports) != self.selection:
                self.selection = devices, ports
                self.state.update(phones=-1 if devices is None else len(devices), ports=len(ports),
                                  revision=self.state["revision"] + 1)

    async def check_selection(self):
        devices, ports = await inventory()
        original, candidates = self.selection
        if devices != original or not self.repair and ports != candidates:
            raise Changed
        return devices[0]

    def check_board(self, connection):
        info = usb.read_info(connection)
        if self.board and self.board != info:
            raise Changed
        self.board = info
        return info

    async def perform(self, action):
        if action == "reset":
            self.selection = self.board = None
            self.repair = False
            with self.lock:
                self.state = dict(stage="connect", busy=True, phones=0, ports=0, windows=sys.platform == "win32",
                                  revision=self.state["revision"])
            return
        if action in ("start", "repair"):
            self.repair = action == "repair"
            self.update("checking", repair=self.repair)
        udid = await self.check_selection()
        if action == "start":
            with usb.open_board(self.selection[1][0]) as connection:
                info = self.check_board(connection)
            await self.check_selection()
            if not info.fingerprint or not re.fullmatch(r"\d{1,3}\.\d{1,3}\.\d{1,3}", info.version):
                self.update("upgrade")
                return
            self.update("verified", board=info.board, paired=info.paired, version=info.version)
            return
        if action == "reveal":
            async with await setup.create_using_usbmux(serial=udid, connection_type="USB", autopair=False) as phone:
                setup.verify_phone(phone, udid)
                await AmfiService(phone).reveal_developer_mode_option_in_ui()
            self.update("developer", revealed=True)
            return
        if action == "write":
            await self.write(udid)
            return
        self.update("trust")
        profile, enabled = await setup.check_developer_mode(udid)
        await self.check_selection()
        version = profile["product_version"]
        if not re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){1,2}", version):
            raise setup.UnsupportedPhone()
        if not enabled:
            self.update("developer", ios=version)
            return
        self.update("services", ios=version)
        await prepare_services(udid, repair_only=self.repair, progress=self.update)
        await self.check_selection()
        if self.repair:
            self.update("repaired")
        else:
            # Check availability now. Regenerate the bundle only on explicit approval.
            self.update("records")
            await pairing_bundle(udid, profile=profile)
            self.update("ready")

    async def write(self, udid):
        self.update("checking")
        with usb.open_board(self.selection[1][0]) as connection:
            info = self.check_board(connection)
            profile, enabled = await setup.check_developer_mode(udid, autopair=False)
            if not enabled or profile["product_version"] != self.snapshot()["ios"]:
                raise Changed
            payload = await pairing_bundle(udid, profile=profile)
            await self.check_selection()
            # No port reopen or retry between final identification and sending the bundle.
            self.update("writing")
            digest = hashlib.sha256(payload).hexdigest()
            result = usb.exchange(connection, "pairing", payload, digest, info.prefix)
            if result == (b"ERROR", "busy"):
                self.update("occupied")
                return
            if result != (b"OK", "saved"):
                self.update("unconfirmed")
                return
        self.update("done")

    async def run_job(self, action):
        task = asyncio.create_task(self.perform(action))
        with self.lock:
            self.active = task
        try:
            await asyncio.wait_for(task, 30 if action == "reveal" else PREPARE_TIMEOUT)
        except asyncio.CancelledError:
            self.update("cancelled")
        except (Changed, setup.DifferentPhone):
            self.update("changed")
        except setup.UnsupportedPhone:
            self.update("unsupported")
        except Exception as error:
            stage = self.snapshot()["stage"]
            if stage in SERVICE_STAGES:
                self.update("serviceTimeout" if isinstance(error, TimeoutError) else "serviceError")
            else:
                self.update({"writing": "unconfirmed", "checking": "boardError", "trust": "trustError",
                             "developer": "revealError"}.get(stage, "changed"))
        finally:
            with self.lock:
                self.active = None
                self.state["busy"] = False

    async def work(self):
        while not self.stopped.is_set():
            try:
                action = self.jobs.get(timeout=1.5)
            except queue.Empty:
                if time.monotonic() - self.last_action > IDLE:
                    self.stopped.set()
                elif self.snapshot()["stage"] == "connect":
                    try:
                        await self.scan()
                    except Exception:
                        self.update("boardError")
            else:
                await self.run_job(action)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def respond(self, status, body=b"", mime="text/plain"):
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        if self.headers.get_all("Host") != [self.server.host]:
            return False
        origins = self.headers.get_all("Origin")
        if origins or self.command == "POST":
            if origins != ["http://" + self.server.host]:
                return False
        if self.command == "GET" and self.path in ASSETS:
            return True
        auth = self.headers.get_all("X-MapinBox", [])
        return len(auth) == 1 and auth[0].isascii() and secrets.compare_digest(auth[0], self.server.token)

    def do_GET(self):
        if not self.allowed():
            return self.respond(403)
        if self.path == "/state":
            return self.respond(200, json.dumps(self.server.session.snapshot()).encode(), "application/json")
        if self.path not in ASSETS:
            return self.respond(404)
        body, mime = self.server.assets[self.path]
        self.respond(200, body, mime)

    def do_POST(self):
        if not self.allowed() or self.path != "/action":
            return self.respond(403)
        length = self.headers.get("Content-Length", "")
        if (self.headers.get_all("Content-Type") != ["application/json"] or self.headers.get("Transfer-Encoding")
                or self.headers.get_all("Content-Length") != [length] or not re.fullmatch("[0-9]{1,3}", length)):
            return self.respond(400)
        try:
            data = json.loads(self.rfile.read(int(length)))
        except ValueError:
            return self.respond(400)
        self.respond(204 if self.server.session.submit(data) else 409)


class Server(ThreadingHTTPServer):
    def __init__(self, assets):
        super().__init__(("127.0.0.1", 0), Handler)
        self.host = f"127.0.0.1:{self.server_port}"
        self.token = secrets.token_urlsafe(32)
        self.session = Session()
        self.assets = assets
        self.timeout = 0.25

    def handle_error(self, *args):
        pass


def assets():
    root = Path(__file__).resolve().parent / "pairing"
    return {url: ((root / name).read_bytes(), mime) for url, (name, mime) in ASSETS.items()}


def main():
    files = assets()
    if sys.argv[1:] == ["--self-test"]:
        messages = []
        print("Pairing self-test is starting the worker.", file=sys.stderr, flush=True)
        asyncio.run(asyncio.wait_for(prepare_services(None, repair_only=True, progress=messages.append), 30))
        if not all(body for body, _ in files.values()) or messages != ["services"]:
            raise SystemExit(1)
        return
    with Server(files) as server:
        session = server.session
        def worker():
            with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
                runner.run(session.work())
        if not webbrowser.open(f"http://{server.host}/#{server.token}"):
            return
        threading.Thread(target=worker, daemon=True).start()
        while not session.stopped.is_set():
            server.handle_request()


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
