import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import provision_amap
import usb_provision


class AmapProfileTests(unittest.TestCase):
    def test_only_the_amap_pair_is_saved_and_sent_to_the_selected_board(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "private" / "amap.json"
            expected = {"key": "k" * 32, "security_code": "s" * 32}
            provision_amap.save_profile(dict(expected, other="discarded"), path)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(json.loads(path.read_text()), expected)
            payload = json.dumps(expected, separators=(",", ":")).encode()
            digest = hashlib.sha256(payload).hexdigest()
            board = Mock(read=Mock(side_effect=[
                b"MAPINBOX_INFO/1 version=0.14.0 protocol=1\n",
                f"MAPINBOX_PROVISION_OK amap {digest} kept\r\n".encode(),
            ]))
            manager = Mock(__enter__=Mock(return_value=board), __exit__=Mock(return_value=False))
            with patch.object(usb_provision.serial, "Serial", return_value=manager), \
                 patch.object(usb_provision.time, "sleep"):
                self.assertEqual(provision_amap.apply_profile("board-a", path), "kept")
            self.assertEqual(board.port, "board-a")
            self.assertEqual([c.args[0] for c in board.write.call_args_list], [
                b"MAPINBOX-INFO/1\n", f"MAPINBOX-PROVISION/1 amap {len(payload)} {digest}\n".encode(), payload
            ])

    def test_network_busy_delays_seed_until_startup_is_idle(self):
        payload = b"fixture"
        digest = hashlib.sha256(payload).hexdigest()
        board = Mock(read=Mock(side_effect=[
            b"MAPINBOX_INFO/1 version=0.16.0 protocol=1\n",
            f"MAPINBOX_PROVISION_ERROR amap {digest} busy\n".encode(),
            f"MAPINBOX_PROVISION_OK amap {digest} written\n".encode(),
        ]))
        with patch.object(usb_provision.serial, "Serial") as serial_port, \
             patch.object(usb_provision.time, "sleep") as sleep, patch("builtins.print"):
            serial_port.return_value.__enter__.return_value = board
            self.assertEqual(usb_provision.provision("fixture", "amap", payload), "written")
        sleep.assert_any_call(1.5)
        serial_port.assert_called_once()
        self.assertEqual(sum(call.args[0] == payload for call in board.write.call_args_list), 2)

    def test_absent_or_invalid_profiles_do_not_open_a_board(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(provision_amap, "provision") as serial:
            path = Path(directory) / "amap.json"
            self.assertIsNone(provision_amap.apply_profile("board-a", path))
            path.write_text('{"key":"malformed"}')
            with self.assertRaises(ValueError):
                provision_amap.apply_profile("board-a", path)
            serial.assert_not_called()

    def test_after_flash_skips_only_profile_errors_and_preserves_serial_failures(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(provision_amap, "PROFILE", Path(tmp) / "new.json"), \
             patch.object(provision_amap, "LEGACY_PROFILE", Path(tmp) / "old.json") as old, \
             patch.object(provision_amap, "provision", side_effect=OSError("serial failed")) as send, \
             patch("sys.argv", ["provision_amap.py", "--after-flash", "--port", "fixture"]), \
             patch("builtins.print") as output:
            for contents in (b"{broken", b"\xff", b"{}"):
                old.write_bytes(contents)
                self.assertIsNone(provision_amap.main())
                self.assertIn("固件已刷入，跳过本机个人高德配置", output.call_args.args[0])
                with self.assertRaises(ValueError):
                    provision_amap.apply_profile("fixture")
            with patch.object(Path, "read_text", side_effect=PermissionError):
                self.assertIsNone(provision_amap.main())
                with self.assertRaises(ValueError):
                    provision_amap.apply_profile("fixture")
            send.assert_not_called()
            provision_amap.save_profile({"key": "k" * 32, "security_code": "s" * 32}, old)
            with self.assertRaisesRegex(OSError, "serial failed"):
                provision_amap.main()

    def test_upgrade_uses_the_previous_profile_until_a_new_one_is_saved(self):
        with tempfile.TemporaryDirectory() as tmp:
            new = Path(tmp) / "new" / "amap.json"
            old = Path(tmp) / "old" / "amap.json"
            provision_amap.save_profile({"key": "a" * 16, "security_code": "s" * 16}, old)
            before = old.read_bytes()
            with patch.object(provision_amap, "PROFILE", new), \
                 patch.object(provision_amap, "LEGACY_PROFILE", old), \
                 patch.object(provision_amap, "provision") as send:
                provision_amap.apply_profile("fixture")
                self.assertEqual(json.loads(send.call_args.args[2])["key"], "a" * 16)
                self.assertFalse(new.exists())
                provision_amap.save_profile({"key": "b" * 16, "security_code": "s" * 16}, new)
                provision_amap.apply_profile("fixture")
                self.assertEqual(json.loads(send.call_args.args[2])["key"], "b" * 16)
                self.assertEqual(old.read_bytes(), before)
