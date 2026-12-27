"""Query Android's actual intent resolver without launching an activity or touching files."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess


def check(serial):
    adb = shutil.which("adb") or str(Path(os.environ["ANDROID_HOME"]) / "platform-tools" / "adb")

    def shell(*args):
        return subprocess.check_output([adb, "-s", serial, "shell", *args], text=True, encoding="utf8", timeout=15)

    api = int(shell("getprop", "ro.build.version.sdk"))
    if api < 31:
        raise SystemExit("These extensionless and mixed-case checks require Android 12 or newer.")
    cases = [
        ("VIEW", "document/75", mime, True)
        for mime in (None, "application/octet-stream", "application/zip", "application/x-zip-compressed",
                     "application/json", "application/x-mgcanvas", "application/vnd.mgcanvas")
    ] + [
        ("VIEW", "data/Vault.mgcanvas", None, True),
        ("VIEW", "data/Vault.mgcanvas", "application/zip", True),
        ("VIEW", "data/Vault.MGCANVAS", "application/zip", True),
        ("VIEW", "document/primary%3AVault%2Fnote.MGCANVAS", None, True),
        ("EDIT", "data/Vault.mgcanvas", "application/json", True),
        ("EDIT", "data/Memo.2026.MgCanvas", "application/octet-stream", True),
        ("SEND", None, "application/octet-stream", True),
        ("SEND", None, "application/x-mgcanvas", True),
        ("SEND", None, "application/zip", False),
        ("VIEW", "document/75", "text/plain", False),
        ("VIEW", "data/other.bin", "application/octet-stream", False),
        ("VIEW", "document/other.bin", None, False),
        ("VIEW", "document/report.json", "application/json", False),
        ("VIEW", "data/photo.jpg", "image/jpeg", False),
        ("VIEW", "data/other.zip", "application/zip", False),
        ("VIEW", "data/Vault.mgcanvas.zip", "application/zip", False),
    ]
    failures = 0
    for action, path, mime, expected in cases:
        args = ["cmd", "package", "query-activities", "--brief", "-a", "android.intent.action." + action,
                "-c", "android.intent.category.DEFAULT"]
        if path:
            args.extend(["-d", "content://qa.provider/" + path])
        if mime:
            args.extend(["-t", mime])
        found = "app.mgcanvas.desktop/" in shell(*args)
        print(action, path, mime, "matched" if found else "excluded", "OK" if found == expected else "FAILED")
        failures += int(found != expected)
    if failures:
        raise SystemExit(f"{failures} of {len(cases)} intent checks failed on API {api}")
    print(f"Verified {len(cases)} intent matches/exclusions on API {api}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("serial", help="ADB device serial, for example emulator-5554")
    check(parser.parse_args().serial)
