"""Run after desktop:assets. Real editor/codec with an isolated Windows file bridge."""
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context

bridge = runpy.run_path(str(Path(__file__).with_name("check-react-browser.py")))

MOCK = """() => {
  const api = window.__TAURI_INTERNALS__, invoke = api.invoke;
  const files = window.linkTest = {revision:1, sources:[], staged:[], published:0, reads:0, probes:0};
  window.chrome.webview = {postMessageWithAdditionalObjects(message, [file]) {
    const key = JSON.parse(message).mg_attachment;
    window.dispatchEvent(new CustomEvent("mg-attachment-file", {detail:[key,"C:/board/"+file.name]}));
  }};
  api.invoke = async (command, args, options) => {
    if (command === "attachment_action") {
      const a=args.action;
      switch(a.kind) {
        case "base":return {path:"C:/board/test.mgcanvas"};
        case "prepare":files.staged=[];return a.pack?"D:/package/test.mgcanvas":"D:/test.mgcanvas";
        case "finish":if(a.commit)files.published++;return "D:/test.mgcanvas";
        case "probe":
          files.probes++;
          files.sources=a.paths;
          return a.paths.map(()=>files.missing?{error:"missing"}:{size:7,revision:String(files.revision)});
        default:return null;
      }
    }
    if (command === "attachment_data") {
      const size=new DataView(args).getUint32(0,true);
      const meta=JSON.parse(new TextDecoder().decode(args.slice(4,4+size)));
      if (meta.ticket) {files.staged.push(meta);return new ArrayBuffer(0);}
      files.reads++;
      return new TextEncoder().encode("a,b\\n"+files.revision+",2").buffer;
    }
    return invoke(command,args,options);
  };
}"""


def check(browser):
    with professional_context(browser, viewport={"width": 1350, "height": 820}) as context:
        route, url = bridge["desktop_route"]()
        context.route("**/*", route)
        bridge["install_windows_bridge"](context)
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        page.goto(url)
        page.locator("#canvas").wait_for()
        page.evaluate(MOCK)

        def until(condition):
            for _ in range(65):
                if page.evaluate(condition):
                    return
                page.wait_for_timeout(100)
            raise AssertionError((condition, errors, page.evaluate("linkTest"), page.locator("#canvas-notice").text_content()))

        def add(name, x):
            page.evaluate("""([name,x])=>{
              const transfer=new DataTransfer();
              transfer.items.add(new File(["hello"],name));
              document.querySelector("#canvas").dispatchEvent(new DragEvent("drop",{
                clientX:x,clientY:235,dataTransfer:transfer,bubbles:true,cancelable:true}));
            }""", [name, x])
            page.wait_for_timeout(260)

        add("readme.txt", 720)
        page.locator("#desktop-settings-open").click()
        page.locator('[data-settings-page="save"]').click()
        field = page.locator('[data-setting="attachmentMode"]')
        expect(field.get_by_role("radio", name="附加")).to_be_checked()
        field.get_by_role("radio", name="引用").check()
        page.keyboard.press("Escape")
        add("报价.csv", 410)
        until("linkTest.reads>0")
        assert page.evaluate("linkTest.sources") == ["C:/board/报价.csv"]
        page.evaluate("linkTest.revision++;linkTest.reads=0")
        until("linkTest.reads>0")
        dialog = page.locator("dialog.attachment-output")

        def options():
            page.evaluate("delete desktopTestFiles.exports['mgcanvas-editable']")
            bridge["native_menu"](page, "project-export-editable")
            expect(dialog).to_be_visible()
            expect(dialog.get_by_role("radio", name="附加")).to_be_checked()
            expect(dialog.locator("input[type=checkbox]")).to_be_hidden()
            expect(dialog).to_contain_text("./报价.csv")

        def submit():
            dialog.get_by_role("button", name="导出").click()
            until("desktopTestFiles.exports['mgcanvas-editable']")
            return json.loads(bytes(page.evaluate("desktopTestFiles.exports['mgcanvas-editable']")))

        options()
        dialog.get_by_role("radio", name="引用").check()
        packing = dialog.get_by_role("checkbox", name="打包到文件夹")
        expect(packing).not_to_be_checked()
        packing.check()
        expect(dialog).to_contain_text("导出的画板只跟随新文件夹里的副本。")
        screenshots = Path(__file__).resolve().parents[1] / "dist/qa/attachment-reference-design"
        screenshots.mkdir(parents=True, exist_ok=True)
        dialog.screenshot(path=screenshots / "export.png")
        dialog.get_by_role("radio", name="附加").check()
        embedded = submit()
        assert len(embedded["assets"]) == 2 and "reference" not in str(embedded)
        assert page.evaluate("linkTest.published") == 0
        for number, pack in enumerate([False, True], 1):
            options()
            dialog.get_by_role("radio", name="引用").check()
            expect(packing).not_to_be_checked()
            if pack:
                packing.check()
            result = submit()
            until(f"linkTest.published==={number}")
            assert len(page.evaluate("linkTest.staged")) == number
            assert not result.get("assets")
            paths = [o["reference"]["path"] for o in result["objects"]]
            assert paths == ["./readme.txt", "./报价.csv" if pack else "C:/board/报价.csv"]
        page.evaluate("linkTest.missing=true")
        options()
        expect(dialog.get_by_role("button", name="导出")).to_be_disabled()
        dialog.get_by_role("radio", name="引用").check()
        expect(dialog.get_by_role("button", name="导出")).to_be_enabled()
        packing.check()
        expect(dialog.get_by_role("button", name="导出")).to_be_disabled()
        page.keyboard.press("Escape")
        assert page.evaluate("localStorage.getItem('mgcanvas.attachment-mode')") == "link"
        # Open the packaged result under the opposite preference. Missing files
        # must not block loading the board or exporting its remaining links.
        page.evaluate("localStorage.setItem('mgcanvas.attachment-mode', 'embed')")
        reopened = page.evaluate("""encoded => desktopTest(["open", {
            fileId:"received", fileName:"received.mgcanvas", encoded
        }])""", json.dumps(result, ensure_ascii=False))
        assert reopened["ok"], reopened
        options()
        expect(dialog).to_contain_text("./readme.txt")
        expect(dialog.get_by_role("button", name="导出")).to_be_disabled()
        page.keyboard.press("Escape")
        page.evaluate("linkTest.missing=false;linkTest.reads=0;window.dispatchEvent(new Event('focus'))")
        until("linkTest.reads>0")
        options()
        expect(dialog.get_by_role("button", name="导出")).to_be_enabled()
        page.keyboard.press("Escape")
        assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        check(browser)
    print("Attachment mode, live update, mixed exports, flat package and missing sources passed")
