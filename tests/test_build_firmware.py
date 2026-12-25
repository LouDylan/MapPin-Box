from pathlib import Path
import tempfile
import unittest

from tools import build_firmware


class HotspotDnsTests(unittest.TestCase):
    def test_only_s3_disables_idf_55_dns_fallback(self):
        root = build_firmware.FIRMWARE
        option = "CONFIG_LWIP_DHCPS_ADD_DNS"
        self.assertIn(option + "=n", (root / "sdkconfig.defaults.esp32s3").read_text().splitlines())
        for name in ("sdkconfig.defaults", "sdkconfig.defaults.esp32"):
            self.assertNotIn(option, (root / name).read_text())

    def test_reused_build_is_checked_before_copying_s3_images(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            header = build / "config/sdkconfig.h"
            header.parent.mkdir()
            header.write_text("#define CONFIG_LWIP_DHCPS_ADD_DNS 1\n")
            with self.assertRaisesRegex(SystemExit, "DNS"):
                build_firmware.check_hotspot_dns("esp32s3", build)
            build_firmware.check_hotspot_dns("esp32", build)
            header.write_text("#define CONFIG_LWIP_DHCPS 1\n")
            build_firmware.check_hotspot_dns("esp32s3", build)
