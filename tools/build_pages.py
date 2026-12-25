#!/usr/bin/env python3
"""Assemble the static GitHub Pages site: 1-Click Web Flasher + Zero-Hardware Live Demo."""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
import shutil
import tomllib

if __package__:
    from .firmware_image import web_parts, write_web_parts
    from .sign_ota import verified_metadata
else:
    from firmware_image import web_parts, write_web_parts
    from sign_ota import verified_metadata

ROOT = Path(__file__).resolve().parents[1]
SITE_SRC = ROOT / "site"
FW_SRC = ROOT / "firmware" / "src"

PORTAL_FILES = [
    ("portal.css", "app.css"),
    ("portal.js", "app.js"),
    ("admin.css", "admin.css"),
    ("admin.js", "admin.js"),
    ("api.mjs", "api.mjs"),
    ("ota.mjs", "ota.mjs"),
    ("i18n.mjs", "i18n.mjs"),
    ("coordinates.mjs", "coordinates.mjs"),
    ("current-location.mjs", "current-location.mjs"),
    ("coord-transform.mjs", "coord-transform.mjs"),
    ("google-sdk.mjs", "google-sdk.mjs"),
    ("hotspot.mjs", "hotspot.mjs"),
    ("landmarks.mjs", "landmarks.mjs"),
    ("lucide-icons.mjs", "lucide-icons.mjs"),
    ("map-coordinates.mjs", "map-coordinates.mjs"),
    ("map-service.mjs", "map-service.mjs"),
    ("map-view.mjs", "map-view.mjs"),
    ("place-picker.mjs", "place-picker.mjs"),
    ("places.mjs", "places.mjs"),
    ("assets/favicon.svg", "favicon.svg"),
    ("assets/licenses.txt", "licenses.txt"),
    ("assets/maplibre-gl.css", "assets/maplibre-gl.css"),
    ("assets/maplibre-gl.mjs", "assets/maplibre-gl.mjs"),
    ("assets/maplibre-gl-worker.mjs", "assets/maplibre-gl-worker.mjs"),
    ("assets/maplibre-gl-shared.mjs", "assets/maplibre-gl-shared.mjs"),
]

ADMIN_PAGES = {
    "system": "System",
    "network": "Wi-Fi",
    "maps": "Map Providers",
    "location": "Location Debug",
    "help": "Help",
}


def firmware_version() -> str:
    cargo = tomllib.loads((ROOT / "firmware" / "Cargo.toml").read_text(encoding="utf-8"))
    return cargo["package"]["version"]


def rewrite_demo_html(html: str, is_admin: bool = False) -> str:
    prefix = "../" if is_admin else "./"
    replacements = [
        ('href="/favicon.svg"', f'href="{prefix}favicon.svg"'),
        ('href="/app.css"', f'href="{prefix}app.css"'),
        ('href="/admin.css"', f'href="{prefix}admin.css"'),
        ('src="/app.js"', f'src="{prefix}app.js"'),
        ('src="/admin.js"', f'src="{prefix}admin.js"'),
        ('href="/licenses.txt"', f'href="{prefix}licenses.txt"'),
        ('href="/admin"', f'href="{prefix}admin/index.html"'),
        ('href="/admin/network"', f'href="{prefix}admin/network.html"'),
        ('href="/admin/maps"', f'href="{prefix}admin/maps.html"'),
        ('href="/admin/location"', f'href="{prefix}admin/location.html"'),
        ('href="/admin/help"', f'href="{prefix}admin/help.html"'),
        ('href="/admin/help#iphone"', f'href="{prefix}admin/help.html#iphone"'),
        ('value="/admin"', f'value="{prefix}admin/index.html"'),
        ('value="/admin/network"', f'value="{prefix}admin/network.html"'),
        ('value="/admin/maps"', f'value="{prefix}admin/maps.html"'),
        ('value="/admin/location"', f'value="{prefix}admin/location.html"'),
        ('value="/admin/help"', f'value="{prefix}admin/help.html"'),
        ('href="/"', f'href="{prefix}index.html"'),
    ]
    for old, new in replacements:
        html = html.replace(old, new)
    bridge_tag = f'<script src="{prefix}demo-bridge.js"></script>\n</head>'
    return html.replace("</head>", bridge_tag, 1)


def rewrite_demo_js(source: str) -> str:
    return (
        source
        .replace("'/assets/maplibre-gl.css'", "new URL('./assets/maplibre-gl.css', import.meta.url).href")
        .replace("'/assets/maplibre-gl.mjs'", "new URL('./assets/maplibre-gl.mjs', import.meta.url).href")
        .replace("'/assets/maplibre-gl-worker.mjs'", "new URL('./assets/maplibre-gl-worker.mjs', import.meta.url).href")
        .replace("'/admin/maps'", "new URL('./admin/maps.html', import.meta.url).href")
        .replace("'/admin/help#iphone'", "new URL('./admin/help.html#iphone', import.meta.url).href")
    )


def build_pages(output: Path, firmware_dir: Path | None = None) -> dict:
    version = firmware_version()
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True, exist_ok=True)

    # 1. Copy landing page & Web Flasher static files
    for item in SITE_SRC.iterdir():
        if item.name == "demo-bridge.js":
            continue
        target = output / item.name
        if item.is_dir():
            shutil.copytree(item, target)
        else:
            shutil.copy2(item, target)

    landing = output / "index.html"
    landing.write_text(landing.read_text(encoding="utf-8").replace("__MAPINBOX_VERSION__", version), encoding="utf-8")

    # 2. Copy release firmware manifests & merged binaries for same-origin Web Flasher
    fw_out = output / "firmware"
    fw_out.mkdir(parents=True, exist_ok=True)
    available_boards: dict[str, dict] = {}
    if firmware_dir and firmware_dir.is_dir():
        for board, chip in (("wrover-e", "ESP32"), ("esp32-s3", "ESP32-S3")):
            manifest = firmware_dir / f"manifest-{board}.json"
            if not manifest.is_file():
                continue
            try:
                data = json.loads(manifest.read_text(encoding="utf-8"))
            except (ValueError, UnicodeError):
                continue
            if not isinstance(data, dict) or not str(data.get("name", "")).startswith("MapinBox "):
                continue
            release = data.get("version")
            if not isinstance(release, str) or not re.fullmatch(r"[0-9]+(?:[.][0-9]+){2}(?:[-+][0-9A-Za-z.-]+)?", release):
                continue
            binary = firmware_dir / f"mapinbox-{board}-v{release}-merged.bin"
            ota = data.get("builds") == [{"chipFamily": chip, "parts": web_parts(binary.name)}]
            parts = web_parts(binary.name, ota=ota)
            if data.get("builds") != [{"chipFamily": chip, "parts": parts}] or not binary.is_file():
                continue
            try:
                write_web_parts(binary, board, fw_out, ota=ota)
            except ValueError:
                continue
            if ota:
                signed = firmware_dir / f"ota-{board}.json"
                info = verified_metadata(signed, board, release, (fw_out / parts[1]["path"]).read_bytes())
                if info:
                    (fw_out / signed.name).write_text(json.dumps(info) + "\n", encoding="ascii")
            shutil.copy2(binary, fw_out / binary.name)
            # Older manifests can force a full erase on boards without Improv Serial.
            # Always show the optional "Erase device" checkbox in ESP Web Tools 10.5.2.
            data["new_install_prompt_erase"] = True
            (fw_out / manifest.name).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            available_boards[board] = {
                "manifest": f"./firmware/{manifest.name}",
                "binary": f"./firmware/{binary.name}",
                "version": release,
            }

    meta = {"version": version, "boards": available_boards}
    (output / "release-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    # 3. Assemble zero-hardware interactive Demo from firmware/src
    demo_dir = output / "demo"
    (demo_dir / "assets").mkdir(parents=True, exist_ok=True)
    (demo_dir / "admin").mkdir(parents=True, exist_ok=True)

    for src_rel, dst_rel in PORTAL_FILES:
        src_path = FW_SRC / src_rel
        if not src_path.is_file():
            continue
        dst_path = demo_dir / dst_rel
        dst_path.parent.mkdir(parents=True, exist_ok=True)
        if src_path.suffix in {".js", ".mjs"} and src_rel not in {
            "assets/maplibre-gl.mjs",
            "assets/maplibre-gl-worker.mjs",
            "assets/maplibre-gl-shared.mjs",
        }:
            dst_path.write_text(rewrite_demo_js(src_path.read_text(encoding="utf-8")), encoding="utf-8")
        else:
            shutil.copy2(src_path, dst_path)

    bridge_src = (SITE_SRC / "demo-bridge.js").read_text(encoding="utf-8").replace("__MAPINBOX_VERSION__", version)
    (demo_dir / "demo-bridge.js").write_text(bridge_src, encoding="utf-8")

    portal_html = (FW_SRC / "portal.html").read_text(encoding="utf-8")
    (demo_dir / "index.html").write_text(rewrite_demo_html(portal_html, is_admin=False), encoding="utf-8")

    admin_shell = (FW_SRC / "admin.html").read_text(encoding="utf-8")
    for page, title in ADMIN_PAGES.items():
        content = (FW_SRC / "admin" / f"{page}.html").read_text(encoding="utf-8")
        rendered = (
            admin_shell
            .replace("{{page}}", page)
            .replace("{{title}}", title)
            .replace("{{content}}", content)
        )
        filename = "index.html" if page == "system" else f"{page}.html"
        (demo_dir / "admin" / filename).write_text(rewrite_demo_html(rendered, is_admin=True), encoding="utf-8")

    return meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "pages")
    parser.add_argument("--firmware-dir", type=Path, help="Optional directory containing merged .bin and manifest-*.json")
    parser.add_argument("--check", action="store_true", help="Verify generated output files exist")
    args = parser.parse_args(argv)
    meta = build_pages(args.output, args.firmware_dir)
    if args.check:
        required = [
            args.output / "index.html",
            args.output / "release-meta.json",
            args.output / "demo" / "index.html",
            args.output / "demo" / "demo-bridge.js",
            args.output / "demo" / "admin" / "index.html",
        ]
        missing = [str(p) for p in required if not p.is_file()]
        if missing:
            raise SystemExit(f"Pages build verification failed, missing: {missing}")
    print(f"Built GitHub Pages bundle at {args.output} (v{meta['version']}, flashable boards: {list(meta['boards'])})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
