import hashlib
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import mapinbox
import restore_device_backup
import usb_provision
from tools import firmware_image


class UsbProvisionPortTests(unittest.TestCase):
    def test_macos_accepts_multiple_esp32_usb_bridges_and_ignores_tty_duplicates(self):
        fake_ports = [
            SimpleNamespace(device="/dev/tty.usbserial-10", vid=0x1A86),
            SimpleNamespace(device="/dev/cu.usbserial-10", vid=0x1A86),
            SimpleNamespace(device="/dev/cu.Bluetooth-Incoming-Port", vid=None),
        ]
        with patch.object(usb_provision, "comports", return_value=fake_ports):
            self.assertEqual(usb_provision.board_port(platform="darwin"), "/dev/cu.usbserial-10")

        cp2102 = [SimpleNamespace(device="/dev/cu.SLAB_USBtoUART", vid=0x10C4)]
        with patch.object(usb_provision, "comports", return_value=cp2102):
            self.assertEqual(usb_provision.board_port(platform="darwin"), "/dev/cu.SLAB_USBtoUART")

        native_jtag = [SimpleNamespace(device="/dev/cu.usbmodem1101", vid=0x303A)]
        with patch.object(usb_provision, "comports", return_value=native_jtag):
            self.assertEqual(usb_provision.board_port(platform="darwin"), "/dev/cu.usbmodem1101")

    def test_linux_and_windows_ports_are_detected(self):
        linux_ports = [
            SimpleNamespace(device="/dev/ttyS0", vid=0x10C4),
            SimpleNamespace(device="/dev/ttyACM0", vid=0x303A),
        ]
        with patch.object(usb_provision, "comports", return_value=linux_ports):
            self.assertEqual(usb_provision.board_port(platform="linux"), "/dev/ttyACM0")

        win_ports = [
            SimpleNamespace(device="COM4", vid=0x1A86),
            SimpleNamespace(device="COM1", vid=0x0000),
        ]
        with patch.object(usb_provision, "comports", return_value=win_ports):
            self.assertEqual(usb_provision.board_port(platform="win32"), "COM4")

    def test_multiple_candidates_report_ports_explicitly(self):
        fake_ports = [
            SimpleNamespace(device="/dev/cu.usbserial-1", vid=0x1A86),
            SimpleNamespace(device="/dev/cu.usbmodem2", vid=0x303A),
        ]
        with patch.object(usb_provision, "comports", return_value=fake_ports):
            with self.assertRaises(RuntimeError) as ctx:
                usb_provision.board_port(platform="darwin")
        self.assertIn("/dev/cu.usbserial-1", str(ctx.exception))
        self.assertIn("/dev/cu.usbmodem2", str(ctx.exception))
        self.assertIn("--port", str(ctx.exception))

    def test_partition_table_validation_checks_exact_userdata_entry(self):
        for table in (firmware_image.TABLE, firmware_image.LEGACY_TABLE):
            restore_device_backup.validate_partition_table_bytes(table[:0xC00])
            restore_device_backup.validate_partition_table_bytes(table)
            for bad in (table[:128], b"\x00" * 32 + table[32:], table + b"\xff"):
                with self.assertRaises(ValueError):
                    restore_device_backup.validate_partition_table_bytes(bad)

    def test_restore_defaults_to_live_table_and_explicit_verification_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            table = Path(tmp) / "partition-table.bin"
            table.write_bytes(firmware_image.LEGACY_TABLE[:0xC00])
            self.assertIsNone(restore_device_backup.local_partition_table())
            self.assertEqual(restore_device_backup.local_partition_table(table), table)
            data = b"\xff" * 0x20000
            for layout in [firmware_image.LEGACY_TABLE, firmware_image.TABLE, b"\xff" * 0xC00]:
                def fake(command, **kwargs):
                    if "read-flash" in command:
                        Path(command[-1]).write_bytes(layout[:0xC00])
                    else:
                        self.assertIn("write-flash", command)
                        self.assertEqual(command[-2], "0x820000")
                        self.assertEqual(Path(command[-1]).read_bytes(), data)

                with patch.object(restore_device_backup.subprocess, "run", side_effect=fake) as run:
                    if layout.startswith(b"\xff"):
                        with self.assertRaises(ValueError):
                            restore_device_backup.restore("fixture", data)
                        self.assertEqual(run.call_count, 1)
                    else:
                        restore_device_backup.restore("fixture", data)
                        self.assertEqual(run.call_count, 2)
            with patch.object(restore_device_backup.subprocess, "run", side_effect=RuntimeError("mismatch")) as run:
                with self.assertRaises(RuntimeError):
                    restore_device_backup.restore("fixture", data, table)
                self.assertIn("verify-flash", run.call_args.args[0])
                self.assertEqual(run.call_count, 1)

    def test_mapinbox_cli_parses_core_subcommands(self):
        parser = mapinbox.build_parser()
        args = parser.parse_args(["flash", "--board", "wrover-e", "--port", "COM3", "--skip-amap"])
        self.assertEqual(args.command, "flash")
        self.assertEqual(args.board, "wrover-e")
        self.assertEqual(args.port, "COM3")
        self.assertTrue(args.skip_amap)

    def test_older_protocol_uses_its_own_prefix_only_after_a_valid_handshake(self):
        old = usb_provision.LEGACY_USB_PREFIX
        payload = b"fixture"
        digest = hashlib.sha256(payload).hexdigest().encode()
        port = MagicMock()
        port.read.side_effect = [
            b"",
            old + b"_INFO/1 version=0.15.0 protocol=1\r\n",
            old + b"_PROVISION_OK pairing " + digest + b" saved\n",
        ]
        with patch.object(usb_provision.serial, "Serial") as serial_port, \
             patch.object(usb_provision.time, "sleep"), \
             patch.object(usb_provision.time, "monotonic", side_effect=[0, 1, 2, 3, 4]):
            serial_port.return_value.__enter__.return_value = port
            self.assertEqual(usb_provision.provision("fixture", "pairing", payload), "saved")
        self.assertEqual([call.args[0] for call in port.write.call_args_list], [
            b"MAPINBOX-INFO/1\n",
            old + b"-INFO/1\n",
            old + b"-PROVISION/1 pairing 7 " + digest + b"\n",
            payload,
        ])

    def test_system_amap_skips_usb_payload_without_affecting_pairing(self):
        payload = b"fixture"
        digest = hashlib.sha256(payload).hexdigest().encode()
        for kind, result in (("amap", "kept"), ("pairing", "saved")):
            port = MagicMock()
            port.read.side_effect = [
                b"MAPINBOX_AMAP/1 sys",
                b"tem\r\nMAPINBOX_INFO/1 version=0.16.0 protocol=1\n",
                b"MAPINBOX_PROVISION_OK pairing " + digest + b" saved\n",
            ]
            with patch.object(usb_provision.serial, "Serial") as serial_port, \
                 patch.object(usb_provision.time, "sleep"):
                serial_port.return_value.__enter__.return_value = port
                self.assertEqual(usb_provision.provision("fixture", kind, payload), result)
            writes = [call.args[0] for call in port.write.call_args_list]
            if kind == "amap":
                self.assertEqual(writes, [b"MAPINBOX-INFO/1\n"])
            else:
                self.assertEqual(writes[-1], payload)

    def test_unknown_protocol_or_wrong_digest_does_not_confirm_a_write(self):
        port = MagicMock()
        port.read.return_value = b"MAPINBOX_INFO/1 version=0.16.0 protocol=2\n"
        with patch.object(usb_provision.time, "monotonic", side_effect=[0, 1, 3, 5]):
            with self.assertRaises(RuntimeError):
                usb_provision.negotiate(port)
        self.assertTrue(all(call.args[0].endswith(b"-INFO/1\n") for call in port.write.call_args_list))
        port.read.return_value = b"MAPINBOX_PROVISION_OK pairing " + b"0" * 64 + b" saved\n"
        with patch.object(usb_provision.time, "monotonic", side_effect=[0, 1, 21]), \
             patch.object(usb_provision.time, "sleep"):
            with self.assertRaises(RuntimeError):
                usb_provision.exchange(port, "pairing", b"fixture", "1" * 64, usb_provision.USB_PREFIX)

    def test_restore_accepts_both_backup_generations_and_rejects_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.mapinboxbackup"
            raw = bytes(restore_device_backup.USERDATA_SIZE)
            for magic in (b"MAPBKUP1", restore_device_backup.LEGACY_MAGIC):
                body = magic + raw
                path.write_bytes(body + hashlib.sha256(body).digest())
                self.assertEqual(restore_device_backup.read_backup(path), raw)
                path.write_bytes(body + bytes(32))
                with self.assertRaises(ValueError):
                    restore_device_backup.read_backup(path)
