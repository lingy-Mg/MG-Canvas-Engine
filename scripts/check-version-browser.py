"""Test version selection, opt-in persistence and recovery with a real offline editor."""
from io import BytesIO
import json
from pathlib import Path
import runpy
import time
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import professional_context, export_action


ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT / "scripts/check-recovery-browser.py"))
edit_label = helpers["edit_label"]
RECORDS = """async () => {
  const db = await new Promise((ok,fail) => {
    const r = indexedDB.open('mg-canvas-board-versions');
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
  try {
    return await new Promise((ok,fail) => {
      const r = db.transaction('versions').objectStore('versions').getAll();
      r.onsuccess = () => ok(r.result.map(v => v.id + ':' + v.hash));
      r.onerror = () => fail(r.error);
    });
  } finally {db.close();}
}"""


def label(doc):
    return doc["document"]["objects"]["flow-submit"]["label"]


def wait_for_rows(page, predicate):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        rows = page.evaluate(RECORDS)
        if predicate(rows):
            return rows
        page.wait_for_timeout(50)
    raise AssertionError((len(rows), page.locator("#status").inner_text()))


def versions(page):
    page.locator("#desktop-file").click()
    page.locator('[data-workbench-command="board-versions"]').click()
    dialog = page.locator("dialog.board-versions")
    expect(dialog).to_be_visible()
    return dialog


def export(page):
    with page.expect_download() as pending:
        export_action(page, "project-export").click()
    return pending.value.path().read_bytes()


def load(page, data):
    page.locator("#project-picker").set_input_files({
        "name": "history.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
    expect(page.locator('#layers [data-id="flow-submit"]')).to_be_attached()


def damage(data, names):
    result = BytesIO()
    with ZipFile(BytesIO(data)) as source, ZipFile(result, "w") as dest:
        for entry in source.infolist():
            dest.writestr(entry, b"{" if entry.filename in names else source.read(entry))
    return result.getvalue()


def verify_rescue(start, source, archive):
    # Keep the latest edits even if a writer produced the same invalid
    # metadata in the main JSON and its mirror. Earlier versions are valid.
    broken = BytesIO()
    with ZipFile(BytesIO(archive)) as original, ZipFile(broken, "w") as output:
        for entry in original.infolist():
            data = original.read(entry)
            if entry.filename in ("board.json", "history/0.json"):
                manifest = json.loads(data)
                manifest["document"]["scriptObjects"] = {"last": {"unknown": 1}, "ids": {}}
                data = json.dumps(manifest).encode()
            output.writestr(entry, data)
    page = start()
    load(page, broken.getvalue())
    notice = page.locator(".rescue-notice")
    notice.locator(":scope > button").click()
    expect(notice.locator("ol")).to_contain_text("scriptObjects")
    expect(notice.locator("ol")).to_contain_text("编号")
    page.keyboard.press("Escape")
    assert label(project_payload(export(page))) == "revision-3"
    page.context.close()

    page = start()
    raw = json.loads(source)
    doc = raw["document"]
    doc["objects"]["flow-submit"]["width"] = -1
    doc["objects"]["flow-review"]["kind"] = "unrecognized"
    doc["damagedMetadata"] = "bad"
    load(page, json.dumps(raw).encode())
    notice = page.locator(".rescue-notice")
    marker = page.locator('[data-rescue-id="flow-submit"]')
    expect(marker).to_be_visible()
    expect(page.locator('[data-rescue-id="flow-review"]')).to_be_visible()
    notice.locator(":scope > button").click()
    expect(notice.locator("ol")).to_contain_text("占位对象")
    metadata = notice.locator("li").filter(has_text="damagedMetadata")
    expect(metadata).to_have_count(1)
    expect(metadata.locator("button")).to_have_count(0)
    notice.locator("li").filter(has_text="flow-submit.width").locator("button").click()
    expect(notice.locator("section")).to_be_hidden()
    expect(marker).to_be_in_viewport()
    page.keyboard.press("F2")
    field = page.locator("textarea.inline-text")
    field.fill("edited after recovery")
    field.press("Enter")
    result = export(page)
    saved = project_payload(result)
    assert label(saved) == "edited after recovery"
    with ZipFile(BytesIO(result)) as repaired:
        assert label(json.loads(repaired.read("history/1.json"))) == label(raw)
    assert saved["document"]["order"] == doc["order"]
    assert saved["document"]["objects"]["flow-review"]["kind"] == "shape"
    assert "damagedMetadata" not in saved["document"]
    load(page, result)
    expect(page.locator(".rescue-notice")).to_have_count(0)
    expect(page.locator("[data-rescue-id]")).to_have_count(0)
    assert label(project_payload(export(page))) == "edited after recovery"
    page.context.close()


def main():
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel="chrome", headless=True)
        errors = []

        def start():
            context = professional_context(browser, viewport={"width": 1440, "height": 900})
            context.set_offline(True)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", lambda dialog: dialog.accept())
            page.set_default_timeout(9000)
            page.goto((ROOT / "dist/Canvas-M5BE-Preview.html").as_uri())
            expect(page.locator("#status")).to_have_attribute("data-workspace", "ready")
            return page

        page = start()
        source = (ROOT / "docs/fixtures/Meeting-Room-Mobile-QA.mgcanvas").read_bytes()
        load(page, source)
        for i in range(4):
            edit_label(page, "revision-" + str(i))
            data = export(page)
            assert label(project_payload(data)) == "revision-" + str(i)
        # No edit, no new encoding. Undo to a previously exported document
        # must instead keep the ZIP just exported as its parent.
        page.evaluate("""() => {
            const send = Worker.prototype.postMessage;
            window.zipWrites = 0;
            Worker.prototype.postMessage = function(message, ...rest) {
                if (message.encoding === 'archive') window.zipWrites++;
                return send.call(this, message, ...rest);
            };
        }""")
        assert export(page) == data
        assert page.evaluate("zipWrites") == 0
        page.locator("#desktop-history [data-workbench-command=undo]").click()
        with ZipFile(BytesIO(export(page))) as undone:
            assert [label(json.loads(undone.read(f"history/{i}.json"))) for i in range(2)] == [
                "revision-2", "revision-3"]
        assert page.evaluate("zipWrites") == 1
        page.locator("#desktop-history [data-workbench-command=redo]").click()
        assert label(project_payload(export(page))) == "revision-3"
        # Start the independent history checks with the original three versions.
        page.context.close()
        page = start()
        load(page, data)
        with ZipFile(BytesIO(data)) as saved:
            assert [label(json.loads(saved.read(f"history/{i}.json"))) for i in range(3)] == [
                "revision-3", "revision-2", "revision-1"]
            assert saved.read("history/0.json") == saved.read("board.json")
        assert "mg-canvas-board-versions" not in page.evaluate("async()=> (await indexedDB.databases()).map(v=>v.name)")
        dialog = versions(page)
        toggle = dialog.locator('input[type="checkbox"]')
        expect(toggle).not_to_be_checked()
        expect(dialog.locator("section button")).to_have_count(3)
        toggle.check()
        expect(toggle).to_be_enabled()
        dialog.locator("section button").nth(1).click()
        expect(page.locator('#layers [data-id="flow-submit"]')).to_contain_text("revision-2")
        assert label(project_payload(export(page))) == "revision-2"
        wait_for_rows(page, bool)
        for i in range(12):
            before = page.evaluate(RECORDS)
            edit_label(page, "retained-" + str(i))
            wait_for_rows(page, lambda ids: set(ids) - set(before))
        wait_for_rows(page, lambda ids: len(ids) == 10)
        page.reload()
        expect(page.locator("#status")).to_have_attribute("data-workspace", "saved")
        # Refuse the main database on the next boot, and remove the small
        # standby snapshots. The separate version library must still work.
        page.evaluate("""() => {
            for (const key of Object.keys(localStorage))
                if (key.includes('standby')) localStorage.removeItem(key);
        }""")
        page.add_init_script("""const originalOpen = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function(name, ...args) {
            if (name === 'mg-canvas-workspaces') throw new DOMException('offline', 'SecurityError');
            return originalOpen.call(this, name, ...args);
        };""")
        page.reload()
        expect(page.locator('#layers [data-id="flow-submit"]')).to_contain_text("retained-11")
        assert label(project_payload(export(page))) == "retained-11"
        dialog = versions(page)
        expect(toggle).to_be_checked()
        rows = dialog.locator("select + section button")
        expect(rows).to_have_count(10)
        toggle.uncheck()
        expect(toggle).to_be_enabled()
        before = page.evaluate(RECORDS)
        rows.last.click()
        expect(page.locator('#layers [data-id="flow-submit"]')).to_contain_text("retained-2")
        assert label(project_payload(export(page))) == "retained-2"
        assert page.evaluate(RECORDS) == before
        page.context.close()
        verify_rescue(start, source, data)
        for count in range(1, 4):
            page = start()
            load(page, damage(data, ["board.json", "history/0.json", "history/1.json"][:count]))
            assert label(project_payload(export(page))) == "revision-" + str(4-count)
            page.context.close()
        assert not errors, errors
        browser.close()
        print("Verified 3 ZIP versions, 3 corruption levels, opt-in history, 10-version rotation, restart, both restore actions, field diagnostics and editing a repaired copy.")


if __name__ == "__main__":
    main()
