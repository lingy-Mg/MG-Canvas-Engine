"""Check the Windows installer binaries with a fresh isolated font cache.

Uses real GitHub downloads. Pass the previous, font-embedded CLI with --baseline
to compare exported PNG bytes for all four styles on the same WebView2.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import uuid

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import toolbar_action

ROOT = Path(__file__).resolve().parents[1]
STYLES = {"sketch": {"Notes", "Draft"}, "marker": {"Notes", "Journal"},
          "fineline": {"Draft", "Fineline"}, "manuscript": {"Draft", "Brush", "Script"}}


def settings(page):
    toolbar_action(page).click()
    for selector in ["#professional-settings", "#all-preferences"]:
        if page.locator(selector).is_visible():
            page.locator(selector).click()
    if not page.locator("#drawing-theme-paper").is_visible():
        page.get_by_role("button", name="画布样式", exact=True).click()
    expect(page.locator("#drawing-theme-paper")).to_be_visible()


def run(args, pw, cache, env, scratch):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    profile = env | {"WEBVIEW2_USER_DATA_FOLDER": str(scratch / "profile"),
                     "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={port}"}
    workbench = subprocess.Popen([args.gui.resolve()], cwd=scratch, env=profile)
    try:
        deadline = time.monotonic()+25
        while time.monotonic() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    break
            except OSError:
                time.sleep(.1)
        browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=15000)
        page = browser.contexts[0].pages[0]
        page.on("pageerror", lambda error: print("WebView2 error", error))
        page.set_default_timeout(10000)
        page.locator("#desktop-more:visible, #desktop-settings-open:visible").wait_for()
        page.evaluate("localStorage.setItem('mg-canvas:workspace-mode','pro')")
        page.reload()
        settings(page)
        cards = page.locator(".drawing-themes")
        expect(cards.locator("[data-writing=missing]")).to_have_count(4)
        assert not list(cache.glob("*.woff2"))
        cards.screenshot(path=args.out / "before.png")
        radio = lambda token: page.locator("#drawing-theme-"+token)
        # Failure to publish a cache file must not change the board.
        cache.touch()
        radio("sketch").click()
        expect(page.locator("#writing-sketch")).to_have_text("点击重试", timeout=90000)
        expect(radio("paper")).to_be_checked()
        cache.unlink()
        radio("sketch").click()
        expect(page.locator("#writing-sketch")).to_have_text("下载中…")
        expect(radio("paper")).to_be_checked()
        radio("ink").click()
        expect(page.locator("#writing-sketch")).to_have_count(0, timeout=90000)
        expect(radio("ink")).to_be_checked()
        found = {}
        for token, names in STYLES.items():
            radio(token).click()
            expect(radio(token)).to_be_checked(timeout=90000)
            files = {f.name.split("-")[0]: f for f in cache.glob("*.woff2")}
            assert set(files) == set(found) | names, files
            for name, file in files.items():
                assert file.read_bytes() == (ROOT / "assets/handwriting" / (name+".woff2")).read_bytes()
                if name in found:
                    assert file.stat().st_mtime_ns == found[name]
                found[name] = file.stat().st_mtime_ns
            print(token, "cached:", sorted(found), flush=True)
        cards.screenshot(path=args.out / "ready.png")
        page.reload()
        settings(page)
        expect(cards.locator("[data-writing]")).to_have_count(0)
        # Check the read-only bridge, then load each style in a fresh WebView.
        for name in found:
            size = page.evaluate("""async font => (await window.__TAURI_INTERNALS__.invoke(
                'desktop_writing', {font,download:false})).byteLength""", name)
            assert size == (ROOT / "assets/handwriting" / (name+".woff2")).stat().st_size
        for token in STYLES:
            radio(token).click()
            expect(radio(token)).to_be_checked()
        page.wait_for_function("""() => ['MG Notes','MG Draft','MG Journal','MG Fineline','MG Brush','MG Script']
            .every(name=>[...document.fonts].some(f=>f.family===name&&f.status==="loaded"))""")
    except Exception:
        if "page" in locals():
            page.screenshot(path=args.out / "failure.png")
        raise
    finally:
        # Only the disposable test profile is ever opened in this process.
        if workbench.poll() is None:
            workbench.terminate()
            workbench.wait(timeout=15)
        time.sleep(1)

    source = json.loads((ROOT / "docs/fixtures/M5R-Vector-Paths.mgcanvas").read_bytes())
    for token in STYLES:
        source["document"]["theme"] = token
        fixture = scratch / (token+".mgcanvas")
        fixture.write_text(json.dumps(source, ensure_ascii=False), encoding="utf-8")
        for exe, suffix in [(args.cli, ""), (args.baseline, "-previous")]:
            if not exe:
                continue
            path = scratch / (token+suffix+".png")
            result = subprocess.run([exe.resolve(), "png", "--file", fixture, "--out", path],
                                    env=env, cwd=scratch, timeout=90, capture_output=True)
            assert result.returncode == 0, result.stdout
            assert json.loads(result.stdout)["networkRequests"] == 0
            if suffix:
                assert path.read_bytes() == (args.out / (token+".png")).read_bytes(), token
            else:
                shutil.copyfile(path, args.out / path.name)
        print(token, "offline PNG OK", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for binary in ("gui", "cli", "baseline"):
        parser.add_argument("--"+binary, type=Path, required=binary!="baseline")
    parser.add_argument("--out", type=Path, default=ROOT/"dist/qa/windows-writing")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    instance = "writing-test-"+uuid.uuid4().hex
    sandbox = Path(tempfile.gettempdir()) / "mgcanvas-instances" / hashlib.sha256(instance.encode()).hexdigest()
    sandbox.mkdir(parents=True)
    try:
        with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
            run(args, pw, sandbox / "handwriting", os.environ | {"MGCANVAS_INSTANCE": instance}, Path(folder))
    finally:
        shutil.rmtree(sandbox)
