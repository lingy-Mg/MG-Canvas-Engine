"""Exercise the toolbox tier list on the actual canvas, including media and a native round trip."""
import base64
import json
import runpy
import struct
import zipfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from animated_images_browser import fixtures
from workspace_browser_controls import export_action, history_action, professional_context, set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/tier-list"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]


def exercise(page, url):
    page.add_init_script("localStorage.setItem('mg-canvas:programmable-controls','off')")
    page.goto(url)
    picker = page.locator("#project-picker")
    picker.set_input_files(dict(name="夏日解暑榜.mgcanvas", mimeType="application/json",
                                buffer=b'{"format":"mg-canvas.project","id":"tier","version":3,"objects":[],"assets":[]}'))
    canvas = page.locator("#canvas")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    set_workspace_theme(page, "light")
    page.locator("#tool-table").click()
    page.locator("#table-options").screenshot(path=OUT / "toolbox.png")
    page.locator("#tool-tier").click()
    expect(page.locator("#tool-tier")).to_have_attribute("aria-pressed", "true")
    x, y = 264, 154
    canvas.click(position={"x": x, "y": y})
    bounds = canvas.bounding_box()
    panel = page.locator("dialog.tier-editor[open]")

    def point(dx, dy):
        return {"x": x + dx, "y": y + dy}

    def click(dx, dy):
        canvas.click(position=point(dx, dy))

    def drag(dx, dy, tx, ty, cancel=False):
        def move(a, b, steps):
            page.mouse.move(bounds["x"] + x + a, bounds["y"] + y + b, steps=steps)
        move(dx, dy, 1)
        page.mouse.down()
        move(tx, ty, 9)
        if cancel:
            page.keyboard.press("Escape")
        page.mouse.up()

    def confirm(label="保存"):
        panel.get_by_role("button", name=label, exact=True).click()
        expect(panel).to_have_count(0)

    def capture(name):
        page.mouse.move(50, 100)
        page.wait_for_timeout(120)
        page.screenshot(path=OUT / (name + ".png"), clip={
            "x": bounds["x"] + x - 22, "y": bounds["y"] + y - 22, "width": 704, "height": 528})

    canvas.press("F2")
    expect(panel.get_by_label("榜单标题")).to_have_value("从夯到拉")
    names = panel.locator(".tier-row input[type=text]")
    assert names.evaluate_all("inputs=>inputs.map(i=>i.value)") == ["夯", "顶级", "人上人", "NPC", "拉完了"]
    panel.get_by_role("button", name="S – D").click()
    expect(names.first).to_have_value("S")
    panel.get_by_role("button", name="添加分档").click()
    expect(names).to_have_count(6)
    page.keyboard.press("Escape")
    page.mouse.click(80, 160)
    capture("default")

    click(495, 28)
    expect(panel.locator("select")).to_have_value("待排")
    panel.locator("textarea").fill("🍉 西瓜\n🧊 冰沙\n🍇 葡萄\n🍍 菠萝\n🥥 椰子\n🍋 柠檬")
    confirm("添加")
    drag(164, 434, 190, 86, cancel=True)
    for target in (86, 86, 156, 295, 226, 365):
        drag(164, 434, 330, target)
    drag(251, 86, 122, 86)
    click(164, 86)
    expect(panel.get_by_label("项目名称")).to_have_value("🧊 冰沙")
    page.keyboard.press("Escape")
    page.mouse.click(80, 160)
    capture("ranked")

    # Touch a tier label, try removing it, then undo. Both tiles must return.
    canvas.tap(position=point(60, 86))
    expect(names.first).to_be_focused()
    panel.get_by_role("button", name="删除分档").first.click()
    confirm()
    history_action(page, "undo")
    click(164, 86)
    expect(panel.get_by_label("项目名称")).to_have_value("🧊 冰沙")
    page.keyboard.press("Escape")
    click(602, 28)
    panel.get_by_label("榜单标题").fill("夏日解暑榜")
    names.first.fill("必吃")
    panel.get_by_label("分档颜色 1", exact=True).fill("#fa916a")
    panel.get_by_role("button", name="下移").nth(2).click()
    expect(names.nth(3)).to_have_value("人上人")
    panel.screenshot(path=OUT / "settings.png")
    confirm()

    click(388, 434)
    panel.locator("input[type=file]").set_input_files(ROOT / "app/brand-icon.png")
    confirm("添加")
    drag(164, 434, 392, 156)
    click(251, 156)
    expect(panel.locator("img")).to_be_visible()
    panel.get_by_label("图片说明（可选）").fill("贴画")
    confirm()
    set_workspace_theme(page, "dark")
    capture("dark")
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / "ranking.mgcanvas"
    download.value.save_as(path)
    with zipfile.ZipFile(path) as archive:
        doc = json.loads(archive.read("board.json"))["document"]
    card = doc["objects"][doc["order"][0]]
    assert len(doc["objects"]) == len(doc["assets"]) == 1
    assert card["label"] == "夏日解暑榜"
    rows = card["content"]["ranking"]["tiers"]
    assert [row["name"] for row in rows] == ["必吃", "顶级", "NPC", "人上人", "拉完了"]
    assert rows[0]["color"] == "#fa916a"
    assert [i["text"] for i in rows[0]["items"]] == ["🧊 冰沙", "🍉 西瓜"]
    assert rows[1]["items"][1]["image"] == card["content"]["media"][0]["path"]


def picture_board(page, url):
    page.goto(url)
    picker, canvas = page.locator("#project-picker"), page.locator("#canvas")
    picker.set_input_files(dict(name="纯图片排行.mgcanvas", mimeType="application/json",
                                buffer=b'{"format":"mg-canvas.project","id":"pictures","version":3,"objects":[],"assets":[]}'))
    expect(page.locator("#status")).to_contain_text("项目已打开")
    set_workspace_theme(page, "light")
    page.locator("#tool-table").click()
    page.locator("#tool-tier").click()
    canvas.click(position={"x": 264, "y": 88})
    bounds = canvas.bounding_box()
    x, y = bounds["x"] + 264, bounds["y"] + 88
    return canvas, x, y


def motion(page, x, y):
    # Each synthetic animation has two different solid frames. Check what actually reached the canvas.
    page.evaluate("""([x,y]) => {
      const c=document.querySelector('#canvas'),z=c.width/c.clientWidth,ctx=c.getContext('2d');
      window.tierPixel=i=>Array.from(ctx.getImageData((x+i*88)*z,y*z,1,1).data).join();
      window.samples=[0,1,2].map(i=>new Set([tierPixel(i)]));
    }""", [x, y])
    page.wait_for_function("""() => {
      samples.forEach((s,i)=>s.add(tierPixel(i)));
      return samples.every(s=>s.size>=2);
    }""", timeout=4000)


def exercise_formats(page, url):
    canvas, x, y = picture_board(page, url)
    data = fixtures()
    pictures = [dict(name=f"image.{ext}", mimeType="image/"+mime, buffer=base64.b64decode(data[key]))
                for ext, mime, key in [("png", "png", "png"), ("gif", "gif", "animatedGif"),
                                       ("webp", "webp", "animatedWebp"), ("avif", "avif", "animatedAvif"),
                                       ("jpg", "jpeg", "jpeg")]]
    # 1x1 24-bit BMP and a small self-contained SVG.
    bmp = struct.pack("<2sI4xIIiiHHII16x4s", b"BM", 58, 54, 40, 1, 1, 1, 24, 0, 4, bytes([12,77,225,0]))
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="lime"/></svg>'
    pictures.extend([dict(name="image.bmp", mimeType="image/bmp", buffer=bmp),
                     dict(name="image.svg", mimeType="image/svg+xml", buffer=svg)])
    with page.expect_file_chooser() as chosen:
        page.mouse.click(x + 398, y + 28)
    chosen.value.set_files(pictures)
    toggles = page.locator(".animation-toggle")
    expect(toggles).to_have_count(3)
    bounds = canvas.bounding_box()
    motion(page, x - bounds["x"] + 251, y - bounds["y"] + 559)
    # Move the GIF out of the pool. A static PNG remains the first file imported.
    page.mouse.move(x + 251, y + 559)
    page.mouse.down()
    page.mouse.move(x + 164, y + 99, steps=8)
    page.mouse.up()
    expect(toggles).to_have_count(3)
    page.wait_for_timeout(150)
    page.screenshot(path=OUT / "formats.png")
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / "formats.mgcanvas"
    download.value.save_as(path)
    with zipfile.ZipFile(path) as archive:
        doc = json.loads(archive.read("board.json"))["document"]
        content = doc["objects"][doc["order"][0]]["content"]
        assert len(content["ranking"]["tiers"][0]["items"]) == 1
        assets = {a["mime"]: archive.read("assets/"+a["id"]+".bin") for a in doc["assets"].values()}
        assert assets == {f["mimeType"]:f["buffer"] for f in pictures}


def reopen_formats(page, url):
    page.goto(url)
    page.locator("#project-picker").set_input_files(OUT / "formats.mgcanvas")
    expect(page.locator("#status")).to_contain_text("项目已打开")
    page.locator("#zoom-reset").click()
    toggles = page.locator(".animation-toggle")
    expect(toggles).to_have_count(3)
    bounds = page.locator("#canvas").bounding_box()
    page.wait_for_timeout(260)
    check_gif(page, bounds["width"]/2 - 166, bounds["height"]/2 - 211)
    toggles.first.click()
    expect(toggles.first).to_have_accessible_name("播放动图")
    expect(toggles.last).to_have_accessible_name("暂停动图")
    toggles.first.click()
    page.wait_for_function("gifRed()>245")
    page.wait_for_function("gifRed()<10")


def check_gif(page, x, y):
    page.evaluate("""([x,y])=>{
      const c=document.querySelector('#canvas'),z=c.width/c.clientWidth;
      window.gifRed=()=>c.getContext('2d').getImageData(x*z,y*z,1,1).data[0];
    }""", [x,y])
    page.wait_for_function("gifRed()>245")
    page.wait_for_function("gifRed()<10")


def exercise_sizes(page, url):
    canvas, x, y = picture_board(page, url)
    panel = page.locator("dialog.tier-editor[open]")
    data = fixtures()
    with page.expect_file_chooser() as chosen:
        page.mouse.click(x + 398, y + 28)
    chosen.value.set_files([dict(name="a.gif", mimeType="image/gif", buffer=base64.b64decode(data["animatedGif"])),
                            dict(name="b.png", mimeType="image/png", buffer=base64.b64decode(data["png"]))])
    toggle = page.locator(".animation-toggle")
    expect(toggle).to_have_count(1)
    page.mouse.move(x + 164, y + 559)
    page.mouse.down()
    page.mouse.move(x + 166, y + 99, steps=8)
    page.mouse.up()
    page.mouse.click(x + 602, y + 28)
    panel.get_by_label("默认图片大小").fill("75")
    panel.get_by_role("button", name="保存").click()
    page.mouse.click(x + 150, y + 99)
    scale = panel.get_by_label("图片大小", exact=True)
    expect(scale).to_have_value("75")
    scale.fill("150")
    panel.screenshot(path=OUT / "picture-size.png")
    panel.get_by_role("button", name="保存").click()
    # Use the actual top-right resize handle. The GIF should keep animating and stay editable.
    page.mouse.move(x + 660, y)
    page.mouse.down()
    page.mouse.move(x + 770, y + 66, steps=9)
    page.mouse.up()
    bounds = canvas.bounding_box()
    check_gif(page, x - bounds["x"] + 180, y - bounds["y"] + 178)
    page.mouse.click(x + 180, y + 178)
    expect(scale).to_have_value("150")
    panel.get_by_role("button", name="恢复默认").click()
    expect(scale).to_have_value("75")
    page.keyboard.press("Escape")
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / "resized.mgcanvas"
    download.value.save_as(path)
    with zipfile.ZipFile(path) as archive:
        doc = json.loads(archive.read("board.json"))["document"]
        card = doc["objects"][doc["order"][0]]
        assert card["width"] > 730 and card["height"] < 644
        ranking = card["content"]["ranking"]
        assert ranking["imageSize"] == 75 and ranking["tiers"][0]["items"][0]["size"] == 150


def exercise_images(page, url):
    canvas, x, y = picture_board(page, url)
    panel = page.locator("dialog.tier-editor[open]")
    # Generate independent PNG files. The card receives neither emoji nor captions.
    def png(glyph):
        data = page.evaluate("""glyph => {
          const c = document.createElement('canvas'); c.width = c.height = 144;
          const ctx = c.getContext('2d'); ctx.font = '112px "Segoe UI Emoji"';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph,72,78);
          return c.toDataURL().split(',')[1];
        }""", glyph)
        return base64.b64decode(data)

    pictures = [dict(name=f"photo-{i}.png", mimeType="image/png", buffer=png(glyph))
                for i, glyph in enumerate(["🍉", "🍓", "🥭", "🍍", "🥝", "🍋", "🍎", "🍇"])]
    with page.expect_file_chooser() as chosen:
        page.mouse.click(x + 398, y + 28)
    assert chosen.value.is_multiple()
    chosen.value.set_files(pictures[:6])
    page.wait_for_function("""() => {
      const c = document.querySelector("#canvas"), z = c.width / c.clientWidth;
      const [r,g,b] = c.getContext("2d").getImageData(420*z,645*z,1,1).data;
      return Math.max(r,g,b)-Math.min(r,g,b)>60;
    }""")
    page.mouse.click(x + 164, y + 559)
    expect(panel.get_by_label("图片说明（可选）")).to_have_value("")
    expect(panel.locator("img")).to_be_visible()
    page.keyboard.press("Escape")
    for row in (0, 0, 1, 2, 3, 4):
        page.mouse.move(x + 164, y + 559)
        page.mouse.down()
        page.mouse.move(x + 370, y + 99 + row * 92, steps=8)
        page.mouse.up()
    # Add one picture by dropping it straight into the second row and another via Ctrl+V.
    page.context.grant_permissions(["clipboard-write", "clipboard-read"])
    canvas.evaluate("""async (node,[x,y,bytes,other]) => {
      const file = data => new File([new Uint8Array(data)],'dropped.png',{type:'image/png'});
      const dt = new DataTransfer(); dt.items.add(file(bytes));
      node.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:x,clientY:y,bubbles:true,cancelable:true}));
      await navigator.clipboard.write([new ClipboardItem({'image/png':file(other)})]);
    }""", [x + 345, y + 191, list(pictures[6]["buffer"]), list(pictures[7]["buffer"])])
    canvas.press("Control+v")
    page.wait_for_timeout(180)
    page.mouse.click(x + 164, y + 559)
    expect(panel.get_by_label("图片说明（可选）")).to_have_value("")
    page.keyboard.press("Escape")
    page.mouse.click(80, 160)
    page.wait_for_timeout(120)
    page.screenshot(path=OUT / "images.png", clip={"x": x-18, "y": y-18, "width": 696, "height": 656})
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    path = OUT / "images.mgcanvas"
    download.value.save_as(path)
    with zipfile.ZipFile(path) as archive:
        doc = json.loads(archive.read("board.json"))["document"]
    assert len(doc["objects"]) == 1 and len(doc["assets"]) == 8
    content = doc["objects"][doc["order"][0]]["content"]
    tiers = content["ranking"]["tiers"]
    rows = [tier["items"] for tier in tiers] + [content["ranking"]["pool"]]
    assert [len(row) for row in rows] == [2, 2, 1, 1, 1, 1]
    assert all(item["image"] and not item["text"] for row in rows for item in row)
    export_action(page, "project-export-png").click()
    expect(page.locator("#png-preview")).to_be_visible()
    page.locator("#png-export-grid").uncheck()
    with page.expect_download() as download:
        page.locator("#png-export-submit").click()
    download.value.save_as(OUT / "images-export.png")


def reopen(page, url, name, caption):
    page.goto(url)
    page.locator("#project-picker").set_input_files(OUT / name)
    expect(page.locator("#status")).to_contain_text("项目已打开")
    panel = page.locator("dialog.tier-editor[open]")
    canvas = page.locator("#canvas")
    bounds = canvas.bounding_box()
    page.locator("#zoom-reset").click()
    page.wait_for_timeout(250)
    point = {"x": bounds["width"]/2 - 79, "y": bounds["height"]/2 - (86 if caption else 119)}
    canvas.click(position=point)
    expect(panel.get_by_label("图片说明（可选）")).to_have_value(caption)
    expect(panel.locator("img")).to_be_visible()
    panel.get_by_role("button", name="删除项目").click()
    history_action(page, "undo")
    canvas.click(position=point)
    expect(panel.locator("img")).to_be_visible()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        for run in [exercise_sizes, exercise_formats, reopen_formats, exercise, exercise_images, lambda p, u: reopen(p, u, "ranking.mgcanvas", "贴画"),
                    lambda p, u: reopen(p, u, "images.mgcanvas", "")]:
            page = professional_context(browser, has_touch=True, viewport={"width": 1280, "height": 840}).new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(5000)
            try:
                run(page, url)
                assert not errors, errors
            except Exception:
                print(errors)
                page.screenshot(path=OUT / "failure.png")
                raise
            finally:
                page.context.close()
        browser.close()
    print("OK tier list, resizing, templates, drag, touch, cancel, undo, picture-only lists, paste, drop, all seven image formats, GIF/WebP/AVIF playback, PNG and native reopen")
