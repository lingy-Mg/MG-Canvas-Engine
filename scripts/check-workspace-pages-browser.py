"""Check seven-page imports, browser recovery and the authorized CLI in isolated Chrome."""

import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PREVIEW = ROOT / "dist/Canvas-M5BE-Preview.html"
SOURCE = ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas"


def sample():
    source = json.loads(SOURCE.read_bytes())
    board = source["document"]
    pages = []
    for index in range(1, 8):
        node = board["objects"]["flow-submit"] | {"at": {"x": index * 1200, "y": index * 700}, "label": f"节点 {index}"}
        image = board["objects"]["qa-picture"] | {"at": {"x": index * 1200 + 150, "y": index * 700}}
        document = {key: board[key] for key in ("schemaVersion", "id", "theme", "assets")} | {
            "objects": {item["id"]: item for item in (node, image)},
            "order": [node["id"], image["id"]],
        }
        pages.append({"id": f"p{index}", "title": "05 现场恢复" if index == 5 else f"第 {index} 页",
                      "document": document, "assets": source["assets"]})
    return {"format": source["format"], "version": 2, "title": "七页回归", "activePageId": "p1", "pages": pages}


def call(page, name, **args):
    return page.evaluate("async ([name, args]) => (await mgCanvasTools.callTool(name, args)).structuredContent",
                         [name, args])


def active(page, id):
    expect(page.get_by_role("navigation", name="工程页面").locator("[aria-current=page]")).to_have_attribute("data-page-id", id)


def edit(page, revision, operation):
    return call(page, "canvas_edit", baseRevision=revision, operationId=operation,
                operations=[{"op": "update", "id": "flow-submit", "fields": {"label": "已提交"}}])


def verify_browser(browser, project, expected):
    with browser.new_context(viewport={"width": 390, "height": 760}, accept_downloads=True) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(PREVIEW.as_uri())
        expect(page.locator("#project-open")).to_be_enabled()
        expect(page.get_by_role("navigation", name="工程页面")).to_have_count(0)
        page.locator("#project-picker").set_input_files(project)
        active(page, "p1")
        expect(page.locator("[data-page-id]")).to_have_count(7)
        page.locator("#zoom-in").click()
        first = call(page, "canvas_read", ids=["flow-submit"])
        changed = edit(page, first["revision"], "first-page")
        assert changed["ok"]
        page.locator("[data-page-id=p7]").click()
        active(page, "p7")
        seventh = call(page, "canvas_read", scope="viewport")
        assert seventh["activePageId"] == "p7" and seventh["objects"][0]["label"] == "节点 7"
        assert not seventh["canUndo"] and seventh["selection"]["count"] == 0
        assert edit(page, changed["revision"], "stale-page")["code"] == "STALE"
        fifth = call(page, "canvas_switch_page", index=5)
        assert fifth["ok"] and fifth["activePageId"] == "p5" and fifth["revision"] != seventh["revision"]
        active(page, "p5")
        page.locator("[data-page-id=p1]").click()
        first_again = call(page, "canvas_read", ids=["flow-submit"])
        assert first_again["viewport"] == first["viewport"] and first_again["canUndo"]
        assert first_again["objects"][0]["label"] == "已提交"
        page.locator("#undo").click()
        assert call(page, "canvas_read", ids=["flow-submit"])["objects"][0]["label"] == "节点 1"
        page.locator("#redo").click()
        page.locator("[data-page-id=p5]").click()
        expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
        page.locator("#save").click()
        expect(page.locator("#open")).to_be_enabled()
        with page.expect_download() as download:
            page.locator("#project-export").click()
        data = json.loads(download.value.path().read_bytes())
        verify_saved(data, expected)
        page.reload()
        active(page, "p5")
        assert call(page, "canvas_read", scope="viewport")["objects"][0]["label"] == "节点 5"
        page.locator("[data-page-id=p1]").click()
        assert call(page, "canvas_read", ids=["flow-submit"])["objects"][0]["label"] == "已提交"
        page.locator("#file-history summary").click()
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("#open").click()
        active(page, "p5")
        assert not errors, errors


def verify_saved(data, expected):
    assert data["activePageId"] == "p5" and len(data["pages"]) == 7
    assert data["pages"][0]["document"]["objects"]["flow-submit"]["label"] == "已提交"
    for saved, original in zip(data["pages"], expected["pages"], strict=True):
        assert saved["assets"] == original["assets"]


def verify_cli(browser, project, descriptor, expected):
    with subprocess.Popen(["node", "scripts/mgcanvas.mjs", "serve", "--file", str(project), "--session", str(descriptor)],
                          cwd=ROOT, stdout=subprocess.PIPE, text=True) as server:
        try:
            url = json.loads(server.stdout.readline())["url"]
            with browser.new_context() as context:
                page = context.new_page()
                page.goto(url)
                active(page, "p1")
                expect(page.locator("#save")).to_be_enabled()
                listed = json.loads(cli(descriptor, "pages"))
                assert listed["pages"][4] == {"id": "p5", "title": "05 现场恢复", "index": 5} and len(listed["pages"]) == 7
                assert edit(page, listed["revision"], "before-cli-switch")["ok"]
                switched = json.loads(cli(descriptor, "page", "5"))
                assert switched["activePageId"] == "p5" and switched["revision"] != listed["revision"]
                active(page, "p5")
                assert call(page, "canvas_read", scope="viewport")["objects"][0]["label"] == "节点 5"
                json.loads(cli(descriptor, "save", "--rev", switched["revision"]))
                verify_saved(json.loads(project.read_bytes()), expected)
        finally:
            server.terminate()


def cli(descriptor, *args):
    return subprocess.check_output(["node", "scripts/mgcanvas.mjs", *args, "--session", str(descriptor)],
                                   cwd=ROOT, timeout=20)


if __name__ == "__main__":
    data = sample()
    with TemporaryDirectory() as directory, sync_playwright() as playwright:
        project = Path(directory) / "seven-pages.mgcanvas"
        project.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            verify_browser(browser, project, data)
            verify_cli(browser, project, project.with_suffix(".session.json"), data)
        finally:
            browser.close()
    print("Verified seven pages in a compact browser, recovery, export and CLI switch/save.")
