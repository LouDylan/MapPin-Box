from types import SimpleNamespace
import unittest
from unittest.mock import patch

import mappin
import restore_device_backup
import usb_provision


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
        valid = b"\x00" * 32 + restore_device_backup.USERDATA_ENTRY + b"\xff" * 64
        restore_device_backup.validate_partition_table_bytes(valid)
        with self.assertRaises(ValueError):
            restore_device_backup.validate_partition_table_bytes(b"\xff" * 128)

    def test_mappin_cli_parses_core_subcommands(self):
        parser = mappin.build_parser()
        args = parser.parse_args(["flash", "--board", "wrover-e", "--port", "COM3", "--skip-amap"])
        self.assertEqual(args.command, "flash")
        self.assertEqual(args.board, "wrover-e")
        self.assertEqual(args.port, "COM3")
        self.assertTrue(args.skip_amap)
