import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import build_pages
import package_release


class ReleaseAndPagesToolTests(unittest.TestCase):
    def test_build_manifest_generates_valid_esp_web_tools_schema(self):
        s3 = package_release.build_manifest("esp32-s3", "0.14.5", "mappin-box-esp32-s3-v0.14.5-merged.bin")
        self.assertEqual(s3["version"], "0.14.5")
        self.assertEqual(s3["builds"][0]["chipFamily"], "ESP32-S3")
        self.assertEqual(s3["builds"][0]["parts"], [{"path": "mappin-box-esp32-s3-v0.14.5-merged.bin", "offset": 0}])

        wrover = package_release.build_manifest("wrover-e", "0.14.5", "mappin-box-wrover-e-v0.14.5-merged.bin")
        self.assertEqual(wrover["builds"][0]["chipFamily"], "ESP32")

    def test_build_pages_assembles_flasher_and_static_demo_with_release_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fw_dir = tmp_path / "fw"
            fw_dir.mkdir()
            (fw_dir / "mappin-box-wrover-e-v0.14.5-merged.bin").write_bytes(b"fake-firmware")
            (fw_dir / "manifest-wrover-e.json").write_text(
                json.dumps(package_release.build_manifest("wrover-e", "0.14.5", "mappin-box-wrover-e-v0.14.5-merged.bin")),
                encoding="utf-8",
            )
            out_dir = tmp_path / "pages"
            meta = build_pages.build_pages(out_dir, firmware_dir=fw_dir)

            self.assertIn("wrover-e", meta["boards"])
            self.assertTrue((out_dir / "index.html").is_file())
            self.assertTrue((out_dir / "demo" / "index.html").is_file())
            self.assertTrue((out_dir / "demo" / "i18n.mjs").is_file())
            self.assertTrue((out_dir / "demo" / "demo-bridge.js").is_file())
            self.assertTrue((out_dir / "demo" / "admin" / "index.html").is_file())
            demo_html = (out_dir / "demo" / "index.html").read_text(encoding="utf-8")
            self.assertIn("./demo-bridge.js", demo_html)
            self.assertIn("./app.js", demo_html)
