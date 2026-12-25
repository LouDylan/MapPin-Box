#!/usr/bin/env python3
"""Build the native desktop pairing bundle on the target platform."""
import argparse
import importlib.metadata as metadata
import os
import platform
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
NAME = "MapinBox Pairing"
ASSETS = ("index.html", "pairing.js", "pairing.css")
SOURCES = ("pairing_assistant.py", "configure_iphone.py", "phones.py", "provision_board.py",
           "usb_provision.py", "tools/build_pairing_assistant.py", "pairing/requirements.txt")


def archive_name(system, machine):
    target = {"Darwin": "macos", "Windows": "windows"}[system]
    arch = {"amd64": "x86_64", "x86_64": "x86_64", "arm64": "arm64"}[machine.lower()]
    if target == "windows" and arch != "x86_64":
        raise ValueError("Use an x64 Python environment on Windows")
    return f"mapinbox-pairing-{target}-{arch}"


def notices(folder):
    """Package only allowlisted project sources, wheel notices and GPL library sources."""
    for path in ("LICENSE", "pairing/THIRD-PARTY.md"):
        shutil.copy2(ROOT / path, folder)
    for path in ("LICENSE", "pairing/THIRD-PARTY.md", *SOURCES, *(f"pairing/{name}" for name in ASSETS)):
        dest = folder / "source" / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / path, dest)
    packages = [f"Python {platform.python_version()}"]
    for dist in sorted(metadata.distributions(), key=lambda d: d.name.lower()):
        packages.append(f"{dist.name}=={dist.version} https://pypi.org/project/{dist.name}/{dist.version}/")
        license_tags = " ".join([dist.metadata.get("License-Expression", ""), dist.metadata.get("License", "")[:80],
                                 *dist.metadata.get_all("Classifier", [])])
        source = "GPL" in license_tags or "GNU" in license_tags
        for path in dist.files or ():
            if ".." in path.parts or path.is_absolute():
                continue
            if path.parts[0].endswith(".dist-info") and path.name.lower().startswith(("license", "copying", "notice")):
                dest = folder / "licenses" / dist.name / Path(*path.parts[1:]).relative_to(
                    "licenses" if path.parts[1] == "licenses" else ".")
            elif source and path.suffix == ".py":
                dest = folder / "third-party" / path
            else:
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(dist.locate_file(path), dest)
    if not (folder / "licenses/pymobiledevice3/LICENSE").is_file():
        raise RuntimeError("Missing pymobiledevice3 license")
    (folder / "packages.txt").write_text("\n".join(packages) + "\n", encoding="utf-8")


def build(output):
    mac = sys.platform == "darwin"
    filename = archive_name(platform.system(), platform.machine())
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        tmp = Path(temp)
        dist = tmp / "dist"
        # Avoid Windows GUI error dialogs blocking an unattended self-test.
        ui = ["--windowed"] if mac else ["--console", "--hide-console", "hide-early"]
        args = [sys.executable, "-m", "PyInstaller", *ui, "--onedir", "--noupx",
                "--name", NAME, "--workpath", str(tmp / "work"), "--specpath", temp, "--distpath", str(dist),
                "--collect-data", "pymobiledevice3", "--recursive-copy-metadata", "pymobiledevice3"]
        for name in ASSETS:
            args += ["--add-data", f"{ROOT / 'pairing' / name}:pairing"]
        if mac:
            args += ["--osx-bundle-identifier", "com.mapinbox.pairing"]
        else:
            args += ["--collect-binaries", "pytun_pmd3"]
        subprocess.run([*args, str(ROOT / "pairing_assistant.py")], cwd=ROOT, check=True)
        folder = tmp / "archive"
        if mac:
            folder.mkdir()
            app = folder / f"{NAME}.app"
            (dist / app.name).rename(app)
            binary = app / "Contents" / "MacOS" / NAME
        else:
            (dist / NAME).rename(folder)
            binary = folder / f"{NAME}.exe"
        subprocess.run([str(binary), "--self-test"], check=True, timeout=90,
                       env={**os.environ, "MAPINBOX_PAIRING_SELF_TEST": "1"})
        notices(folder)
        if mac:
            subprocess.run(["ditto", "-c", "-k", "--norsrc", str(folder),
                            str(output / f"{filename}.zip")], check=True)
        else:
            shutil.make_archive(str(output / filename), "zip", folder)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    build(parser.parse_args().output.resolve())
