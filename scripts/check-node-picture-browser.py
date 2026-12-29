"""Check node and topic image input in the built editor with an isolated, in-memory clipboard."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import open_menu_group, professional_context


ROOT = Path(__file__).resolve().parents[1]
EDITOR = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))
CLIPBOARD = run_path(str(ROOT / "scripts/check-react-clipboard.py"))["HOOK"]


def verify(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script(CLIPBOARD)
    page.add_init_script(EDITOR["RENDER_PROBE"])
    page.goto(EDITOR["PREVIEW"].as_uri())
    page.wait_for_function("typeof window.mgCanvasTools?.callTool === 'function'")
    board = EDITOR["Editor"](page)
    board.open(EDITOR["project"](EDITOR["shape"]("flow", "提交", -260, 85), EDITOR["mind"]()))
    original = board.objects()
    notice = page.locator("#canvas-notice")

    def image(width, height, color):
        return page.evaluate("""([w,h,color]) => {
            const c=document.createElement("canvas");c.width=w;c.height=h;
            const ctx=c.getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
            return c.toDataURL().split(",")[1];
        }""", [width, height, color])

    def settled():
        page.wait_for_function("""async () => !(await mgCanvasTools.callTool("canvas_read"))
            .structuredContent.blockingReasons.includes("IMPORTING")""")
        board.frame()
        assert not errors, errors

    def paste(data, **extra):
        expect(board.canvas).to_be_focused()
        assert page.evaluate("qaPaste", {"plain": "", "image": data, "mime": "image/png", **extra})
        settled()
        return board.objects()

    def undo():
        board.key("Control+z")
        return board.objects()

    def menu(point, action):
        page.mouse.click(*point, button="right")
        panel = open_menu_group(page, "文字与图片")
        panel.locator(f'[data-menu-key="{action}"]').click()
        board.frame()

    def check_painted_ratio(rgb, ratio, larger_than=0):
        return page.wait_for_function("""([color,ratio,minWidth]) => {
            const canvas=document.querySelector('#canvas'),ctx=canvas.getContext('2d');
            const {width:w,height:h}=canvas,p=ctx.getImageData(0,0,w,h).data;
            let left=w,right=0,top=h,bottom=0;
            for(let i=0;i<p.length;i+=4){
              if(p[i]!==color[0]||p[i+1]!==color[1]||p[i+2]!==color[2])continue;
              const x=(i/4)%w,y=Math.floor(i/(4*w));
              left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
            }
            const box=canvas.getBoundingClientRect(),width=(right-left+1)*box.width/w;
            if(width<=minWidth||bottom<=top||Math.abs((right-left+1)/(bottom-top+1)/ratio-1)>=.08)return false;
            return {x:box.left+(left+right+1)*box.width/(2*w),y:box.top+(top+bottom+1)*box.height/(2*h),
                    width,height:(bottom-top+1)*box.height/h};
        }""", arg=[rgb, ratio, larger_than]).json_value()

    def check_image_grips(rgb, ratio, source_width, before, *, topic=False):
        # Hit the painted bitmap, independent of its location within the node.
        bounds = check_painted_ratio(rgb, ratio)
        page.mouse.click(bounds["x"], bounds["y"])
        grips = page.locator(".node-picture-grips")
        expect(grips.locator("button[data-corner]:visible")).to_have_count(4)
        assert board.objects() == before
        se = grips.locator('button[data-corner="se"]')
        revision = board.read()["revision"]
        preview, readout = grips.locator("img"), grips.locator("output")
        for cancel in (True, False):
            box = se.bounding_box()
            x, y = box["x"] + box["width"]/2, box["y"] + box["height"]/2
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + bounds["width"]*.34, y + bounds["height"]*.48, steps=8)
            expect(preview).to_be_visible()
            expect(readout).to_be_visible()
            request_w, request_h = map(int, readout.inner_text().split("×"))
            assert abs(request_w/ratio-request_h) <= 1
            assert board.read()["revision"] == revision and board.objects() == before
            if cancel:
                page.keyboard.press("Escape")
                expect(preview).to_be_hidden()
            page.mouse.up()
            settled()
            expect(readout).to_be_hidden()
            if cancel:
                assert board.read()["revision"] == revision and board.objects() == before
                assert abs(grips.bounding_box()["width"] - bounds["width"]) < 3
        after = board.objects()
        if topic:
            changed = after["map"]["topics"]["first"]
            assert changed["text"] == "分支一" and after["map"]["origin"] == before["map"]["origin"]
            width = changed["image"]["width"]
        else:
            assert after["flow"]["label"] == before["flow"]["label"]
            width = after["flow"]["imageSettings"]["width"]
        assert width == request_w and width * board.read()["viewport"]["zoom"] > bounds["width"] * 1.05
        check_painted_ratio(rgb, ratio, larger_than=bounds["width"]*1.05)
        assert undo() == before
        restored = check_painted_ratio(rgb, ratio)
        assert abs(restored["width"] - bounds["width"]) < 3
        page.mouse.dblclick(restored["x"], restored["y"])
        viewer = page.locator(".node-picture-viewer")
        expect(viewer).to_be_visible()
        expect(viewer.locator("img")).to_have_js_property("naturalWidth", source_width)
        # The viewer occupies the window but never changes the board camera.
        size = viewer.bounding_box()
        assert size["width"] >= page.viewport_size["width"] - 20 and size["height"] >= page.viewport_size["height"] - 20
        assert abs(viewer.locator("img").bounding_box()["width"] - source_width) < 1
        assert viewer.locator("button svg").evaluate_all("(items)=>items.every(i=>i.getBBox().width>0)")
        page.keyboard.press("+")
        expect(viewer.locator("output")).to_have_text("140%")
        page.keyboard.press("0")
        expect(viewer.locator("output")).to_have_text("100%")
        page.keyboard.press("Escape")
        expect(viewer).to_be_hidden()
        assert board.objects() == before

    wide = image(400, 200, "#dc2c4b")
    tall = image(210, 630, "#0d8567")
    page.mouse.click(*board.node("flow"))
    first = paste(wide)
    expect(notice).to_contain_text("已添加图片")
    expect(notice).to_contain_text("Ctrl+Z")
    assert set(first) == set(original) and first["flow"]["assetId"]
    for key in ("at", "width", "height", "label"):
        assert first["flow"][key] == original["flow"][key]
    check_image_grips([220, 44, 75], 2, 400, first)
    menu(board.node("flow"), "node-original")
    viewer = page.locator(".node-picture-viewer")
    expect(viewer).to_be_visible()
    expect(viewer.locator("img")).to_have_js_property("naturalWidth", 400)
    viewer.get_by_role("button", name="放大", exact=True).click()
    expect(viewer.locator("output")).to_have_text("140%")
    page.keyboard.press("Escape")
    expect(viewer).to_be_hidden()
    assert board.objects() == first
    menu(board.node("flow"), "node-image-only")
    plain = board.objects()["flow"]
    assert plain["imageSettings"]["only"] and plain["label"] == "提交"
    check_painted_ratio([220, 44, 75], 2)
    assert undo() == first
    assert paste("YWJj") == first
    expect(notice).to_contain_text("导入失败")
    second = paste(tall)
    expect(notice).to_contain_text("已替换图片")
    assert second["flow"]["assetId"] != first["flow"]["assetId"]
    assert undo() == first
    assert undo() == original

    # Losing the target while the image is decoded must neither attach it to
    # the new selection nor drop an independent copy on the canvas.
    if "flow" not in board.read()["selection"]["ids"]:
        page.mouse.click(*board.node("flow"))
    page.evaluate("qaHoldImage()")
    assert page.evaluate("qaPaste", {"plain": "", "image": wide, "mime": "image/png"})
    page.wait_for_function("typeof window.qaResumeImage === 'function'")
    board.label("分支一")
    page.evaluate("qaResumeImage()")
    settled()
    assert board.objects() == original

    ref = {"mapId": "map", "topicId": "first"}
    assert board.read()["selection"]["focusedTopic"] == ref
    panel = page.locator("#mind-quick-panel")
    expect(panel).to_be_visible()
    expect(panel.locator('[name="topicText"], .node-picture-actions')).to_have_count(0)
    picture_settings = panel.locator(".node-picture-actions").get_by_role("button", name="图片设置", include_hidden=True)
    branch = paste(tall)
    expect(picture_settings).to_be_enabled()
    attached = branch["map"]["topics"]["first"]["image"]
    assert (attached["pixelWidth"], attached["pixelHeight"]) == (210, 630)
    assert branch["map"]["origin"] == original["map"]["origin"]
    assert board.read()["selection"]["focusedTopic"] == ref
    assert set(branch["map"]["topics"]) == set(original["map"]["topics"])
    check_image_grips([13, 133, 103], 1/3, 210, branch, topic=True)
    menu(page.evaluate("paintedLabels['分支一']"), "node-image-settings")
    settings = page.locator(".node-picture-settings")
    expect(settings).to_be_visible()
    settings.get_by_role("button", name="仅图片（无边框）").click()
    settings.locator('[name="width"]').fill("40")
    expect(settings.locator('[name="height"]')).to_have_value("120")
    settings.get_by_role("button", name="应用", exact=True).click()
    expect(settings).to_be_hidden()
    only = board.objects()["map"]["topics"]["first"]
    assert only["text"] == "分支一" and only["image"]["only"] and only["image"]["width"] == 40
    expect(picture_settings).to_be_enabled()
    expect(panel.locator('.font-picker:visible, [name="topicText"]:visible, .topic-appearance:visible')).to_have_count(0)
    check_painted_ratio([13, 133, 103], 1/3)
    assert undo() == branch
    assert paste(wide)["map"]["topics"]["first"]["image"]["assetId"] != attached["assetId"]
    assert undo() == branch
    assert undo() == original

    board.label("回归根主题")
    rooted = paste(wide)
    assert rooted["map"]["topics"]["root"]["image"]["assetId"]
    # A copied branch can include both its image resource and a PNG
    # preview. Pasting into another topic must keep the editable subtree.
    copied = page.evaluate("qaCopy()")
    board.label("分支二")
    nested = paste(tall, plain=copied["text"], html=copied["html"])
    topics = nested["map"]["topics"]
    added, = topics["second"]["childIds"]
    assert topics[added]["text"] == "回归根主题"
    assert topics[added]["image"] == rooted["map"]["topics"]["root"]["image"]
    assert not topics["second"].get("image")
    assert undo() == rooted
    assert undo() == original
    x, y = page.evaluate("paintedLabels['分支二']")
    page.evaluate("""([x,y,data]) => {
        const transfer=new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(atob(data), c=>c.charCodeAt(0))],"file.png",{type:"image/png"}));
        document.querySelector("#canvas").dispatchEvent(new DragEvent("drop",
            {bubbles:true,cancelable:true,clientX:x,clientY:y,dataTransfer:transfer}));
    }""", [x, y, wide])
    settled()
    assert board.objects()["map"]["topics"]["second"]["image"]["assetId"]
    assert undo() == original

    # A blank selection preserves ordinary original-size paste. A later copy
    # of that object can be embedded into a node without losing original bytes.
    board.canvas.click(position={"x": 480, "y": 190})
    standalone = paste(wide)
    extra, = standalone.keys() - original.keys()
    obj = standalone[extra]
    assert (obj["kind"], obj["width"], obj["height"]) == ("image", 400, 200)
    copied = page.evaluate("qaCopy()")
    page.mouse.click(*board.node("flow"))
    pasted = paste(tall, plain=copied["text"], html=copied["html"])
    assert pasted["flow"]["assetId"] == obj["assetId"]
    assert undo() == standalone
    assert undo() == original

    page.mouse.click(*board.node("flow"))
    board.key("Control+Shift+l")
    assert paste(wide) == original
    expect(notice).to_contain_text("节点已锁定")
    board.key("Control+Shift+l")
    assert page.evaluate("qaPaste", {"plain": "", "files": [
        {"name": "first.png", "data": wide}, {"name": "second.png", "data": tall},
    ]})
    settled()
    many = board.objects()
    assert many["flow"] == original["flow"]
    assert sum(item["kind"] == "image" for item in many.values()) == 2
    assert undo() == original

    # The explicit point in the blank-area menu takes precedence even if a
    # shape is still selected when the asynchronous clipboard read begins.
    if "flow" not in board.read()["selection"]["ids"]:
        page.mouse.click(*board.node("flow"))
    page.evaluate("""data => {
        const blob=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"image/png"});
        navigator.clipboard.read=async()=>[new ClipboardItem({"image/png":blob})];
    }""", wide)
    board.canvas.click(position={"x": 480, "y": 190}, button="right")
    page.locator('#arrange-menu [data-menu-key="paste"]').click()
    expect(board.status).to_contain_text("图片已嵌入")
    placed = board.objects()
    assert len(placed) == len(original)+1 and placed["flow"] == original["flow"]
    assert undo() == original
    assert not errors, errors
    print("Node and topic images passed paste, replacement, undo, corner resize, preview, locking and clipboard cases.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", help="Optional path to a Chromium executable")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        options = {"executable_path": args.browser} if args.browser else {"channel": "chrome"}
        browser = playwright.chromium.launch(headless=True, **options)
        try:
            with professional_context(browser, viewport={"width": 1440, "height": 900}, reduced_motion="reduce") as ctx:
                verify(ctx.new_page())
        finally:
            browser.close()
