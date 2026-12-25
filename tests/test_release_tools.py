import hashlib
import json
import re
import struct
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import build_pages
import firmware_image
import mapinbox
import package_release
import sign_ota
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat


def merged_image(board, *, ota=True, version="0.16.0", payload_size=256):
    """Two minimal ESP images with the same offsets and SHA-256 trailers as espflash."""
    start, chip = {"wrover-e": (0x1000, 0), "esp32-s3": (0, 9)}[board]
    header = bytearray(24)
    header[:2] = b"\xe9\x01"
    struct.pack_into("<H", header, 12, chip)
    header[23] = 1
    desc = struct.pack("<I12x32s32s", 0xABCD5432, version.encode(), b"mapinbox").ljust(payload_size, b"\0")
    segment = struct.pack("<II", 0x40000000, len(desc)) + desc
    image = bytes(header) + segment + bytes(15 - len(desc) % 16) + b"\xf9"
    image += hashlib.sha256(image).digest()
    table = firmware_image.TABLE if ota else firmware_image.LEGACY_TABLE
    if payload_size > 0x1000:
        return merged_image(board, ota=ota)[:0x20000] + image
    boot = (b"\xff" * start + image).ljust(0x8000, b"\xff") + table
    return boot.ljust(0x20000, b"\xff") + image


class ReleaseAndPagesToolTests(unittest.TestCase):
    def test_build_manifest_generates_valid_esp_web_tools_schema(self):
        s3 = package_release.build_manifest("esp32-s3", "0.14.5", "mapinbox-esp32-s3-v0.14.5-merged.bin")
        self.assertEqual(s3["version"], "0.14.5")
        self.assertIs(s3["new_install_prompt_erase"], True)
        self.assertEqual(s3["builds"][0]["chipFamily"], "ESP32-S3")
        self.assertEqual(s3["builds"][0]["parts"], [
            {"path": "mapinbox-esp32-s3-v0.14.5-boot.bin", "offset": 0},
            {"path": "mapinbox-esp32-s3-v0.14.5-app.bin", "offset": 0x20000},
            {"path": "mapinbox-esp32-s3-v0.14.5-otadata.bin", "offset": 0x840000},
        ])

        wrover = package_release.build_manifest("wrover-e", "0.14.5", "mapinbox-wrover-e-v0.14.5-merged.bin")
        self.assertEqual(wrover["builds"][0]["chipFamily"], "ESP32")
        self.assertIs(wrover["new_install_prompt_erase"], True)

    def test_build_pages_assembles_flasher_and_static_demo_with_release_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fw_dir = tmp_path / "fw"
            fw_dir.mkdir()
            (fw_dir / "mapinbox-wrover-e-v0.14.5-merged.bin").write_bytes(merged_image("wrover-e", ota=False))
            (fw_dir / "manifest-wrover-e.json").write_text(
                json.dumps(package_release.build_manifest("wrover-e", "0.14.5", "mapinbox-wrover-e-v0.14.5-merged.bin", ota=False)),
                encoding="utf-8",
            )
            out_dir = tmp_path / "pages"
            meta = build_pages.build_pages(out_dir, firmware_dir=fw_dir)

            self.assertIn("wrover-e", meta["boards"])
            self.assertFalse(list((out_dir / "firmware").glob("*otadata.bin")))
            self.assertFalse(list((out_dir / "firmware").glob("ota-*.json")))
            self.assertTrue((out_dir / "demo/ota.mjs").is_file())
            self.assertTrue((out_dir / "index.html").is_file())
            self.assertTrue((out_dir / "demo" / "index.html").is_file())
            self.assertTrue((out_dir / "demo" / "i18n.mjs").is_file())
            self.assertTrue((out_dir / "demo" / "demo-bridge.js").is_file())
            self.assertTrue((out_dir / "demo" / "admin" / "index.html").is_file())
            demo_html = (out_dir / "demo" / "index.html").read_text(encoding="utf-8")
            self.assertIn("./demo-bridge.js", demo_html)
            self.assertIn("./app.js", demo_html)

    def test_demo_settings_and_language_images_resolve_under_a_pages_subdirectory(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "MapinBox"
            build_pages.build_pages(output)
            admin = output / "demo" / "admin"
            pages = set(admin.glob("*.html"))
            self.assertEqual(len(pages), len(build_pages.ADMIN_PAGES))
            for page in pages:
                html = page.read_text(encoding="utf-8")
                choices = re.findall(r'<option value="([^"]+)" data-i18n="nav_', html)
                self.assertTrue(all(not path.startswith("/") for path in choices))
                self.assertEqual({(admin / path).resolve() for path in choices}, {p.resolve() for p in pages})
                self.assertIn('src="../demo-bridge.js"', html)
            for lang in ("en", "zh"):
                for prefix in ("iphone", "iphone-pair"):
                    self.assertGreater((output / f"{prefix}-{lang}.jpg").stat().st_size, 0)

    def test_pages_publishes_only_a_matching_board_image_and_manifest(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            fw = base / "fw"
            fw.mkdir()
            board = "esp32-s3"
            manifest = fw / f"manifest-{board}.json"
            image = fw / "mapinbox-esp32-s3-v0.16.0-merged.bin"
            valid = package_release.build_manifest(board, "0.16.0", image.name)
            # Pages must override the unsafe flag in an otherwise valid older manifest.
            valid["new_install_prompt_erase"] = False
            manifest.write_text(json.dumps(valid))
            out = base / "pages"

            def check_hidden():
                meta = build_pages.build_pages(out, fw)
                self.assertEqual(meta["boards"], {})
                self.assertEqual(list((out / "firmware").iterdir()), [])

            check_hidden()  # A manifest may be left over from an older release.
            image.touch()
            check_hidden()
            image.write_bytes(b"fixture")
            check_hidden()
            image.write_bytes(merged_image(board).ljust(0x820001, b"\xff"))
            check_hidden()
            image.write_bytes(merged_image(board))
            for invalid in [
                dict(valid, name="Previous product"),
                dict(valid, version="0.14.0"),
                dict(valid, builds=[]),
                dict(valid, builds=[{"chipFamily": "ESP32-S3", "parts": [{"path": image.name, "offset": 0}]}]),
                dict(valid, builds=[dict(valid["builds"][0], chipFamily="ESP32")]),
                package_release.build_manifest(board, "0.16.0", "../wrong-image.bin"),
            ]:
                manifest.write_text(json.dumps(invalid))
                check_hidden()
            manifest.write_text("not valid JSON")
            check_hidden()
            manifest.write_text(json.dumps(valid))
            meta = build_pages.build_pages(out, fw)
            self.assertEqual(meta["boards"][board]["binary"], f"./firmware/{image.name}")
            self.assertEqual((out / "firmware" / image.name).read_bytes(), image.read_bytes())
            browser = json.loads((out / "firmware" / manifest.name).read_text())
            parts = browser["builds"][0]["parts"]
            self.assertEqual([part["offset"] for part in parts], [0, 0x20000, 0x840000])
            self.assertIs(browser["new_install_prompt_erase"], True)
            landing = (out / "index.html").read_text()
            self.assertIn("esp-web-tools@10.5.2/dist/web/install-button.js", landing)
            self.assertIn("leave Erase device unchecked", landing)
            self.assertIn("不要勾选 Erase device", landing)
            self.assertEqual((out / "firmware" / parts[0]["path"]).read_bytes(), image.read_bytes()[:0x9000])
            self.assertEqual((out / "firmware" / parts[1]["path"]).read_bytes(), image.read_bytes()[0x20000:])
            self.assertEqual((out / "firmware" / parts[2]["path"]).read_bytes(), b"\xff" * 8192)
            self.assertFalse((out / "firmware" / f"ota-{board}.json").exists())
            self.assertEqual(json.loads(manifest.read_text()), valid)
            self.assertIn(f'v{build_pages.firmware_version()}', (out / "index.html").read_text())
            self.assertIn("MapinBox", (out / "demo/index.html").read_text())
            self.assertIn("MIT License", (out / "demo/licenses.txt").read_text())

    def test_package_skips_chip_padding_and_rejects_images_overlapping_userdata(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "build"
            src.mkdir()
            for name in ["mapinbox", "bootloader.bin", "partition-table.bin"]:
                (src / name).touch()
            (src / "partition-table.bin").write_bytes(firmware_image.TABLE[:0xc00])
            out = Path(tmp) / "release"
            output = merged_image("esp32-s3")

            def fake_save_image(command, check):
                self.assertEqual(command[command.index("--target-app-partition") + 1], "ota_0")
                self.assertIn("--skip-padding", command)
                self.assertIn("--merge", command)
                Path(command[-1]).write_bytes(output)

            with patch.object(package_release, "BUILD_OUTPUT", src), \
                 patch.object(package_release.shutil, "which", return_value="espflash"), \
                 patch.object(package_release.subprocess, "run", side_effect=fake_save_image):
                binary, manifest = package_release.package_board("esp32-s3", "0.16.0", out)
                self.assertEqual(binary.read_bytes(), output)
                parts = json.loads(manifest.read_text())["builds"][0]["parts"]
                self.assertEqual([part["offset"] for part in parts], [0, 0x20000, 0x840000])
                self.assertEqual((out / parts[0]["path"]).read_bytes(), output[:0x9000])
                self.assertEqual((out / parts[1]["path"]).read_bytes(), output[0x20000:])
                with patch.object(package_release, "firmware_version", return_value="0.16.0"), \
                     patch("builtins.print"):
                    package_release.main(["--board", "esp32-s3", "--output", str(out)])
                sums = (out / "SHA256SUMS.txt").read_text().splitlines()
                self.assertEqual(len(sums), 4)
                for artifact in (binary, *(out / part["path"] for part in parts)):
                    digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
                    self.assertIn(f"{digest}  {artifact.name}", sums)
                output = output.ljust(0x820001, b"\xff")
                with self.assertRaisesRegex(SystemExit, "userdata"):
                    package_release.package_board("esp32-s3", "0.16.1", out)
                self.assertFalse((out / "mapinbox-esp32-s3-v0.16.1-merged.bin").exists())

    def test_cli_skips_both_nvs_partitions_for_new_and_legacy_releases(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "image.bin"
            for board in ("wrover-e", "esp32-s3"):
                for ota in (False, True):
                    raw = merged_image(board, ota=ota)
                    args = mapinbox.build_parser().parse_args(
                        ["flash", "--board", board, "--port", "fixture", "--image", str(path), "--skip-amap"]
                    )

                    def fake_write(command, cwd):
                        self.assertIn("write-flash", command)
                        self.assertNotIn(str(path), command)
                        parts = command[command.index("16MB") + 1:]
                        expected = ["0x0", "0x20000"] + (["0x840000"] if ota else [])
                        self.assertEqual(parts[::2], expected)
                        self.assertEqual(Path(parts[1]).read_bytes(), raw[:0x9000])
                        self.assertEqual(Path(parts[3]).read_bytes(), raw[0x20000:])
                        if ota:
                            self.assertEqual(Path(parts[5]).read_bytes(), b"\xff" * 8192)
                        return SimpleNamespace(returncode=0)

                    with patch.object(mapinbox.subprocess, "run", side_effect=fake_write) as writer:
                        path.write_bytes(raw)
                        self.assertEqual(mapinbox.flash_board(args), 0)
                        path.write_bytes(raw.ljust(16 * 1024 * 1024, b"\xff"))
                        self.assertEqual(mapinbox.flash_board(args), 0)
                        self.assertEqual(writer.call_count, 2)

    def test_cli_rejects_an_unverified_image_before_esptool_starts(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(mapinbox.subprocess, "run") as writer:
            path = Path(tmp) / "image.bin"
            args = mapinbox.build_parser().parse_args(
                ["flash", "--board", "esp32-s3", "--port", "fixture", "--image", str(path)]
            )
            raw = merged_image("esp32-s3")
            for bad in (raw[:-1], merged_image("wrover-e"), raw.ljust(0x820001, b"\xff"),
                        raw.ljust(16 * 1024 * 1024 - 1, b"\xff") + b"\x01"):
                path.write_bytes(bad)
                with self.assertRaises(SystemExit):
                    mapinbox.flash_board(args)
            for offset in (0, 0x8000, 0x8064, 0x8090, 0x9000, 0x20000, 0x2000C, 0x20020):
                changed = bytearray(raw)
                changed[offset] ^= 1
                path.write_bytes(changed)
                with self.assertRaises(SystemExit):
                    mapinbox.flash_board(args)
            writer.assert_not_called()

    def test_local_flash_erases_only_otadata_by_label_and_rejects_unknown_tables(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(mapinbox, "ROOT", Path(tmp)), \
                patch.object(mapinbox.shutil, "which", return_value="espflash"), \
                patch.object(mapinbox.subprocess, "run", return_value=SimpleNamespace(returncode=0)) as writer:
            output = Path(tmp) / "firmware/build-output"
            output.mkdir(parents=True)
            for name in ["bootloader.bin", "mapinbox"]:
                (output / name).touch()
            args = mapinbox.build_parser().parse_args(
                ["flash", "--board", "esp32-s3", "--port", "fixture", "--skip-amap"]
            )
            table = output / "partition-table.bin"
            for layout, slot in [(firmware_image.TABLE, "ota_0"), (firmware_image.LEGACY_TABLE, "factory")]:
                table.write_bytes(layout[:0xC00])
                self.assertEqual(mapinbox.flash_board(args), 0)
                cmd = writer.call_args.args[0]
                self.assertEqual(cmd[cmd.index("--target-app-partition") + 1], slot)
                self.assertNotIn("--erase-all", cmd)
                if slot == "ota_0":
                    self.assertEqual(cmd[cmd.index("--erase-parts") + 1], "otadata")
                else:
                    self.assertNotIn("--erase-parts", cmd)
            table.write_bytes(b"\xff" * 0xC00)
            with self.assertRaises(SystemExit):
                mapinbox.flash_board(args)
            self.assertEqual(writer.call_count, 2)

    def test_dual_layout_rejects_mismatched_manifest_slot_overflow_and_modified_padding(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture-merged.bin"
            raw = merged_image("esp32-s3")
            padded = raw.ljust(0x842000, b"\xff")
            path.write_bytes(padded)
            self.assertEqual(firmware_image.flash_segments(path, "esp32-s3")[2], b"\xff" * 8192)
            with self.assertRaisesRegex(ValueError, "Manifest"):
                firmware_image.write_web_parts(path, "esp32-s3", Path(tmp), ota=False)
            for offset in (0x820000, 0x83FFFF, 0x840000, 0x841FFF):
                damaged = bytearray(padded)
                damaged[offset] = 0
                path.write_bytes(damaged)
                with self.assertRaises(ValueError):
                    firmware_image.flash_segments(path, "esp32-s3")
            path.write_bytes(merged_image("esp32-s3", payload_size=0x7B0000))
            with self.assertRaisesRegex(ValueError, "both OTA slots"):
                firmware_image.flash_segments(path, "esp32-s3")


class OtaSigningTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.release = self.base / "release"
        self.release.mkdir()
        self.version = package_release.firmware_version()
        for board in package_release.BOARDS:
            self.prepare(board, self.version)
        key = Ed25519PrivateKey.generate()
        self.pem = key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption())
        public = key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        self.enterContext(patch.object(sign_ota, "PUBLIC_KEY", public))

    def prepare(self, board, embedded):
        binary = self.release / f"mapinbox-{board}-v{self.version}-merged.bin"
        binary.write_bytes(merged_image(board, version=embedded))
        firmware_image.write_web_parts(binary, board, self.release, ota=True)
        manifest = package_release.build_manifest(board, self.version, binary.name)
        (self.release / f"manifest-{board}.json").write_text(json.dumps(manifest))

    def test_cli_signs_both_boards_and_pages_only_serves_matching_signed_apps(self):
        pem = self.base / "fixture.pem"
        pem.write_bytes(self.pem)
        with patch.object(sys, "argv", ["sign_ota", "--release", str(self.release), "--key-file", str(pem)]):
            sign_ota.main()
        out = self.base / "pages"
        build_pages.build_pages(out, self.release)
        for board in package_release.BOARDS:
            info = json.loads((out / "firmware" / f"ota-{board}.json").read_text())
            app = (out / "firmware" / f"mapinbox-{board}-v{self.version}-app.bin").read_bytes()
            self.assertEqual(info["sha256"], hashlib.sha256(app).hexdigest())
            self.assertEqual(info["size"], len(app))
            self.assertEqual(set(info), {"board", "layout", "version", "size", "sha256", "signature"})
            self.assertEqual(sign_ota.signed_bytes(info), (
                f"mapinbox-ota-v1\n{board}\ndual-16m-v1\n{self.version}\n{len(app)}\n{info['sha256']}\n"
            ).encode("ascii"))
        self.assertFalse(list(out.rglob("*.pem")))
        path = self.release / "ota-esp32-s3.json"
        valid = json.loads(path.read_text())
        for field, value in [("board", "wrover-e"), ("version", "1.0.0"), ("layout", "factory"),
                             ("size", 1), ("sha256", "0" * 64), ("signature", "0" * 128),
                             ("url", "https://example.org/evil.bin")]:
            path.write_text(json.dumps(dict(valid, **{field: value})))
            build_pages.build_pages(out, self.release)
            self.assertFalse((out / "firmware" / path.name).exists())
            self.assertTrue((out / "firmware" / "ota-wrover-e.json").exists())
            self.assertTrue((out / "firmware" / "manifest-esp32-s3.json").exists())

    def test_rejects_mislabeled_old_build_and_wrong_identity_without_partial_signing(self):
        self.prepare("wrover-e", "0.1.0")
        with self.assertRaisesRegex(ValueError, "descriptor"):
            sign_ota.sign_release(self.release, self.pem)
        with patch.object(sign_ota, "PUBLIC_KEY", bytes(32)), self.assertRaisesRegex(ValueError, "trust root"):
            sign_ota.sign_release(self.release, self.pem)
        self.assertFalse(list(self.release.glob("ota-*.json")))

    def test_rejects_replaced_app_and_unsafe_version(self):
        app = self.release / f"mapinbox-wrover-e-v{self.version}-app.bin"
        app.write_bytes(app.read_bytes() + b"x")
        with self.assertRaisesRegex(ValueError, "differ"):
            sign_ota.sign_release(self.release, self.pem)
        for version in ("01.2.3", "0.20.0-rc1", "1.2.3+release", "4294967296.0.0"):
            with self.assertRaisesRegex(ValueError, "stable"):
                sign_ota.metadata("esp32-s3", version, app.read_bytes())
