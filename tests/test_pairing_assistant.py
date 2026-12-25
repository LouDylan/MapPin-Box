import asyncio
from contextlib import nullcontext
from io import BytesIO, StringIO
import json
import multiprocessing
import os
from pathlib import Path
import subprocess
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock, patch

import pairing_assistant as app
import usb_provision as usb
from tools.build_pairing_assistant import archive_name
from tools import build_pairing_assistant as builder

PHONE = "00000000-0000000000000001"
PORT = "/fixture/private-board-port"
USB = ((PHONE,), (PORT,))
BOARD = usb.BoardInfo(b"MAPINBOX", "0.17.0", True, "esp32-s3", True, b"f" * 32)
PROFILE = {"name": "private-name", "product_type": "iPhone15,3", "product_version": "27.2.1"}


def stalled_download(udid, repair_only, sender):
    # Model a blocking image GET or TSS POST that never yields to asyncio.
    sender.send_bytes(b"image")
    time.sleep(60)


class PackagingTests(unittest.TestCase):
    def test_only_windows_hides_a_console_and_both_bundles_run_the_real_test(self):
        for system, platform, arch in [("Windows", "win32", "AMD64"), ("Darwin", "darwin", "arm64")]:
            with self.subTest(system=system), \
                 patch.object(builder, "sys", SimpleNamespace(platform=platform, executable="python")), \
                 patch.object(builder.platform, "system", return_value=system), \
                 patch.object(builder.platform, "machine", return_value=arch), \
                 patch.object(builder.tempfile, "TemporaryDirectory", return_value=nullcontext("mock")), \
                 patch.object(Path, "mkdir"), patch.object(Path, "rename"), \
                 patch.object(builder, "notices"), patch.object(builder.shutil, "make_archive"), \
                 patch.object(builder.subprocess, "run") as run:
                builder.build(Path("output"))
                package, check = run.call_args_list[:2]
                args = package.args[0]
                if system == "Windows":
                    self.assertEqual(args[3:6], ["--console", "--hide-console", "hide-early"])
                    self.assertNotIn("--windowed", args)
                    self.assertTrue(check.args[0][0].endswith("MapinBox Pairing.exe"))
                else:
                    self.assertIn("--windowed", args)
                    self.assertNotIn("--hide-console", args)
                    self.assertTrue(check.args[0][0].endswith("MapinBox Pairing"))
                self.assertEqual(check.args[0][1:], ["--self-test"])
                self.assertEqual(check.kwargs["timeout"], 90)
                self.assertTrue(check.kwargs["check"])
                self.assertEqual(check.kwargs["env"]["MAPINBOX_PAIRING_SELF_TEST"], "1")

    def test_only_the_build_test_and_its_worker_keep_diagnostic_streams(self):
        marker = "MAPINBOX_PAIRING_SELF_TEST"
        for args, building, diagnostic in [
            ([], True, False), (["--self-test", "extra"], True, False),
            (["--self-test"], False, False), (["--multiprocessing-fork"], False, False),
            (["--self-test"], True, True), (["--multiprocessing-fork", "parent_pid=1"], True, True),
        ]:
            stdout, stderr = StringIO(), StringIO()
            streams = SimpleNamespace(argv=["app", *args], stdin=None, stdout=stdout, stderr=stderr)
            env = {marker: "1"} if building else {}
            with self.subTest(args=args, building=building), patch.object(app, "sys", streams), \
                 patch.object(app.os, "environ", env), patch.object(app.logging, "disable") as disable:
                app._configure_streams()
                for stream in (streams.stdin, streams.stdout, streams.stderr):
                    self.addCleanup(stream.close)
                self.assertEqual(streams.stdin.read(), "")
                self.assertEqual(streams.stdout is stdout, diagnostic)
                self.assertEqual(streams.stderr is stderr, diagnostic)
                self.assertEqual(disable.called, not diagnostic)
                self.assertEqual(marker in env, diagnostic)

    def test_device_free_self_test_spawns_and_reaches_the_worker(self):
        result = subprocess.run([sys.executable, "-B", app.__file__, "--self-test"], check=True, timeout=90,
                                env={**os.environ, "MAPINBOX_PAIRING_SELF_TEST": "1"},
                                capture_output=True, text=True)
        self.assertIn("Pairing self-test is starting the worker.", result.stderr)
        self.assertIn("Pairing self-test worker is ready.", result.stderr)

    def test_self_test_requires_the_service_message_even_after_a_clean_exit(self):
        with patch.object(app, "prepare_services", AsyncMock(return_value=None)), \
             patch.object(app.sys, "argv", ["app", "--self-test"]), patch.object(app.sys, "stderr", StringIO()):
            with self.assertRaises(SystemExit) as failure:
                app.main()
        self.assertEqual(failure.exception.code, 1)


class WorkerPipeTests(unittest.IsolatedAsyncioTestCase):
    @staticmethod
    def windows_error(code=109):
        error = BrokenPipeError()
        error.winerror = code
        return error

    async def run_pipe(self, polls, reads, progress, exitcode=0):
        receiver = MagicMock()
        receiver.poll.side_effect = polls
        receiver.recv_bytes.side_effect = reads
        context = Mock()
        context.Pipe.return_value = receiver, MagicMock()
        process = context.Process.return_value
        process.is_alive.return_value = False
        process.exitcode = exitcode
        with patch.object(multiprocessing, "get_context", return_value=context):
            try:
                await app.prepare_services(None, repair_only=True, progress=progress)
            finally:
                process.join.assert_called_once_with()
                process.close.assert_called_once_with()
        return receiver

    async def test_drains_messages_after_exit_before_poll_or_read_reports_eof(self):
        for end in (EOFError(), self.windows_error()):
            for during_poll in (True, False):
                with self.subTest(end=end, during_poll=during_poll):
                    stages = []
                    pipe = await self.run_pipe([True, True, end if during_poll else True],
                                               [b"services", b"image", end], stages.append)
                    self.assertEqual(stages, ["services", "image"])
                    self.assertEqual(pipe.poll.call_count, 3)
        stages = []
        await self.run_pipe([True, False], [b"services"], stages.append)
        self.assertEqual(stages, ["services"])

    async def test_pipe_end_does_not_mask_an_unsuccessful_exit(self):
        for code, failure in [(1, RuntimeError), (2, app.Changed)]:
            stages = []
            with self.subTest(code=code), self.assertRaises(failure):
                await self.run_pipe([True, self.windows_error()], [b"services"], stages.append, code)
            self.assertEqual(stages, ["services"])

    async def test_unrelated_pipe_errors_and_progress_exceptions_propagate(self):
        for polls, reads, callback in [
            ([self.windows_error(5)], [], Mock()),
            ([True], [self.windows_error(5)], Mock()),
            ([True], [b"services"], Mock(side_effect=self.windows_error())),
            ([True], [b"services"], Mock(side_effect=EOFError())),
        ]:
            with self.subTest(polls=polls, reads=reads), self.assertRaises((BrokenPipeError, EOFError)):
                await self.run_pipe(polls, reads, callback)


class PairingTests(unittest.IsolatedAsyncioTestCase):
    prepare_original = staticmethod(app.prepare_services)

    def setUp(self):
        self.session = app.Session()
        self.inventory = self.start(patch.object(app, "inventory", AsyncMock(return_value=USB)))
        self.open_board = self.start(patch.object(usb, "open_board", return_value=nullcontext(Mock())))
        self.read_info = self.start(patch.object(usb, "read_info", return_value=BOARD))
        self.write = self.start(patch.object(usb, "exchange", return_value=(b"OK", "saved")))
        self.check = self.start(patch.object(app.setup, "check_developer_mode", AsyncMock(return_value=(PROFILE, True))))
        self.prepare = self.start(patch.object(app, "prepare_services", AsyncMock()))
        self.bundle = self.start(patch.object(app, "pairing_bundle", AsyncMock(return_value=b"private-bundle")))

    def start(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def submit(self, action, **flags):
        return self.session.submit(dict(action=action, revision=self.session.snapshot()["revision"], **flags))

    async def run_action(self, action, **flags):
        self.assertTrue(self.submit(action, **flags))
        self.assertFalse(self.submit(action, **flags))
        await self.session.run_job(self.session.jobs.get_nowait())
        state = self.session.snapshot()
        self.assertFalse(state["busy"])
        for secret in (PHONE, PORT, "private", "f" * 32, "iPhone15,3"):
            self.assertNotIn(secret, json.dumps(state))
        return state["stage"]

    async def ready(self):
        await self.session.scan()
        self.assertEqual(await self.run_action("start"), "verified")
        self.check.assert_not_awaited()
        self.assertEqual(await self.run_action("prepare"), "ready")
        self.write.assert_not_called()

    async def test_scan_and_ambiguous_or_changed_selection_never_open_either_device(self):
        for devices in [((), (PORT,)), ((PHONE, "other"), (PORT,)), ((PHONE,), (PORT, "other"))]:
            self.inventory.return_value = devices
            await self.session.scan()
            self.assertFalse(self.submit("start"))
        self.inventory.return_value = USB
        await self.session.scan()
        stale = self.session.snapshot()["revision"]
        self.inventory.return_value = (("another",), (PORT,))
        await self.session.scan()
        self.assertFalse(self.session.submit(dict(action="start", revision=stale)))
        self.inventory.return_value = USB
        self.assertEqual(await self.run_action("start"), "changed")
        self.check.assert_not_awaited()
        self.open_board.assert_not_called()

    async def test_old_firmware_cannot_be_mistaken_for_an_unpaired_board(self):
        self.read_info.return_value = usb.BoardInfo(b"MAPINBOX", "0.16.0", False)
        await self.session.scan()
        self.assertEqual(await self.run_action("start"), "upgrade")
        self.assertFalse(self.submit("prepare"))
        self.assertFalse(self.submit("write", authorize=True, restored=True))
        self.check.assert_not_awaited()

    async def test_replacement_needs_both_explicit_approvals_and_final_proof(self):
        await self.ready()
        for data in ({}, {"authorize":True}, {"restored":True}, {"authorize":True, "restored":1}):
            self.assertFalse(self.submit("write", **data))
        self.assertEqual(await self.run_action("write", authorize=True, restored=True), "done")
        self.assertEqual(self.read_info.call_count, 2)
        self.check.assert_awaited_with(PHONE, autopair=False)
        self.write.assert_called_once()
        self.assertFalse(self.submit("write", authorize=True, restored=True))

    async def test_first_use_still_needs_authorization(self):
        self.read_info.return_value = usb.BoardInfo(b"MAPINBOX", "0.17.0", True, "wrover-e", False, b"e" * 32)
        await self.ready()
        self.assertFalse(self.submit("write"))
        self.assertEqual(await self.run_action("write", authorize=True), "done")

    async def test_no_board_write_if_same_port_has_a_different_fingerprint(self):
        await self.ready()
        self.read_info.return_value = usb.BoardInfo(b"MAPINBOX", "0.17.0", True, "esp32-s3", True, b"e" * 32)
        self.assertEqual(await self.run_action("write", authorize=True, restored=True), "changed")
        self.write.assert_not_called()

    async def test_phone_removed_during_final_verification(self):
        await self.ready()
        self.inventory.side_effect = [USB, ((), (PORT,))]
        self.assertEqual(await self.run_action("write", authorize=True, restored=True), "changed")
        self.write.assert_not_called()

    async def test_no_ack_no_success_or_silent_retry(self):
        await self.ready()
        self.write.side_effect = RuntimeError("private-bundle")
        self.assertEqual(await self.run_action("write", authorize=True, restored=True), "unconfirmed")
        self.write.assert_called_once()

    async def test_prepare_timeout_never_writes(self):
        self.prepare.side_effect = TimeoutError("private-name")
        await self.session.scan()
        await self.run_action("start")
        self.assertEqual(await self.run_action("prepare"), "serviceTimeout")
        self.write.assert_not_called()

    async def test_repair_and_explicit_reveal_do_not_touch_any_board(self):
        self.inventory.return_value = ((PHONE,), ())
        await self.session.scan()
        self.check.side_effect = [(PROFILE, False), (PROFILE, True)]
        self.assertEqual(await self.run_action("repair"), "developer")
        self.prepare.assert_not_awaited()
        phone = SimpleNamespace(udid=PHONE)
        with patch.object(app.setup, "create_using_usbmux", AsyncMock(return_value=nullcontext(phone))), \
             patch.object(app, "AmfiService") as amfi:
            amfi.return_value.reveal_developer_mode_option_in_ui = AsyncMock()
            self.assertEqual(await self.run_action("reveal"), "developer")
            amfi.return_value.reveal_developer_mode_option_in_ui.assert_awaited_once()
            amfi.return_value.enable_developer_mode.assert_not_called()
        self.assertEqual(await self.run_action("retry"), "repaired")
        self.prepare.assert_awaited_once_with(PHONE, repair_only=True, progress=self.session.update)
        self.open_board.assert_not_called()
        self.bundle.assert_not_awaited()
        self.write.assert_not_called()

    async def test_second_tunnel_checks_identity_before_accessing_location_service(self):
        with patch.object(app.setup, "UserspaceRsdTunnel", side_effect=[
            nullcontext(SimpleNamespace(udid=PHONE)), nullcontext(SimpleNamespace(udid="other"))
        ]), patch.object(app.setup, "ensure_developer_image", AsyncMock()), \
             patch.object(app.setup, "DvtProvider") as provider, patch.object(app.setup, "CoreDeviceTunnelService") as remote:
            with self.assertRaises(app.setup.DifferentPhone):
                await app.setup.prepare_identity(PHONE, repair_only=True)
            provider.assert_not_called()
            remote.assert_not_called()

    async def test_blocked_download_is_reaped_on_deadline_and_user_cancel(self):
        previous = {p.pid for p in multiprocessing.active_children()}
        for cancel in (True, False):
            with self.subTest(cancel=cancel), patch.object(app, "_service_worker", stalled_download), \
                 patch.object(app, "prepare_services", self.prepare_original), \
                 patch.object(app, "PREPARE_TIMEOUT", 15 if cancel else 4):
                self.session = app.Session()
                await self.session.scan()
                await self.run_action("start")
                self.assertTrue(self.submit("prepare"))
                job = asyncio.create_task(self.session.run_job(self.session.jobs.get_nowait()))
                while not job.done() and self.session.snapshot()["stage"] != "image":
                    await asyncio.sleep(0.05)
                self.assertEqual(self.session.snapshot()["stage"], "image")
                self.assertFalse(self.submit("write", authorize=True, restored=True))
                if cancel:
                    self.assertTrue(self.submit("cancel"))
                    self.assertFalse(self.submit("cancel"))
                await asyncio.wait_for(job, 6)
                self.assertEqual(self.session.snapshot()["stage"], "cancelled" if cancel else "serviceTimeout")
                self.assertEqual({p.pid for p in multiprocessing.active_children()} - previous, set())
                self.assertEqual(await self.run_action("reset"), "connect")
        self.bundle.assert_not_called()
        self.write.assert_not_called()

    async def test_can_cancel_trust_but_not_a_serial_write(self):
        async def delayed(*args, **kwargs):
            await asyncio.sleep(60)
        self.check.side_effect = delayed
        await self.session.scan()
        self.assertTrue(self.submit("repair"))
        job = asyncio.create_task(self.session.run_job(self.session.jobs.get_nowait()))
        while not job.done() and self.session.snapshot()["stage"] != "trust":
            await asyncio.sleep(0.01)
        self.assertTrue(self.submit("cancel"))
        await asyncio.wait_for(job, 1)
        self.assertEqual(self.session.snapshot()["stage"], "cancelled")
        self.session.update("writing", busy=True)
        self.assertFalse(self.submit("cancel"))
        self.write.assert_not_called()


class LocalInterfaceTests(unittest.TestCase):
    def setUp(self):
        self.server = SimpleNamespace(host="127.0.0.1:12345", token="fixture-token", session=app.Session(), assets=app.assets())

    def request(self, method="GET", path="/state", host="127.0.0.1:12345", token="fixture-token", origin=None, body=b""):
        headers = [f"{method} {path} HTTP/1.0", f"Host: {host}", "Content-Type: application/json",
                   f"Content-Length: {len(body)}", f"X-MapinBox: {token}"]
        if origin:
            headers.append("Origin: " + origin)
        sock = Mock()
        sock.makefile.return_value = BytesIO(("\r\n".join(headers) + "\r\n\r\n").encode() + body)
        app.Handler(sock, ("127.0.0.1", 123), self.server)
        return b"".join(call.args[0] for call in sock.sendall.call_args_list)

    def test_same_origin_and_token_are_both_required(self):
        for kwargs in [{"token":"bad"}, {"host":"bad"}, {"origin":"https://example.org"}]:
            self.assertIn(b"403", self.request(**kwargs))
        body = b'{"action":"exit","revision":0}'
        self.assertIn(b"403", self.request(method="POST", path="/action", body=body))
        self.assertFalse(self.server.session.stopped.is_set())
        self.assertIn(b"204", self.request(method="POST", path="/action", origin="http://" + self.server.host, body=body))
        self.assertTrue(self.server.session.stopped.is_set())

    def test_local_assets_allowlist_and_private_state(self):
        self.assertIn(b"404", self.request(path="/../phones.py"))
        result = self.request()
        self.assertIn(b"no-store", result)
        self.assertIn(b"frame-ancestors 'none'", result)
        self.assertNotIn(b"Access-Control-Allow-Origin", result)
        self.assertNotIn(self.server.token.encode(), result)
        self.assertIn(b"history.replaceState", self.request(path="/pairing.js"))
        self.assertNotIn(b"https://", self.request(path="/"))

    def test_fragmented_status_and_optional_legacy_info(self):
        connection = Mock()
        connection.read.side_effect = [
            b"MAPINBOX_AMAP/1 system\r\nMAPINBOX_BOARD/1 board=esp32-s3 paired=1 id=" + b"f" * 32 + b"\r",
            b"\nMAPINBOX_INFO/1 version=0.17.0 protocol=1\r\n"]
        self.assertEqual(usb.read_info(connection), BOARD)
        connection.read.side_effect = [b"MAPINBOX_INFO/1 version=0.16.0 protocol=1\r\n"]
        self.assertIsNone(usb.read_info(connection).paired)

    def test_release_filenames_are_platform_specific(self):
        self.assertEqual(archive_name("Darwin", "arm64"), "mapinbox-pairing-macos-arm64")
        self.assertEqual(archive_name("Darwin", "x86_64"), "mapinbox-pairing-macos-x86_64")
        self.assertEqual(archive_name("Windows", "AMD64"), "mapinbox-pairing-windows-x86_64")
