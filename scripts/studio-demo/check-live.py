"""Build both demos through Chrome's registered WebMCP tools and test the exported projects.

Run npm run build first. By default everything stays in dist/qa/studio-demo.
Pass --fixtures to replace the two reviewed examples after all checks have passed.
"""
import argparse
import base64
import json
import runpy
import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/studio-demo"
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
discover = runpy.run_path(str(ROOT / "scripts/check-canvas-tools-browser.py"))["discover_native"]
locate = runpy.run_path(str(ROOT / "skills/mg-canvas-diagrams/examples/sheet-probe.py"))["locate"]


def build(browser, url, demo, title):
    project = OUT / (demo + ".mgcanvas")
    ops = json.loads((OUT / (demo + ".json")).read_bytes())
    trials = [op for op in ops if op["op"] == "previewScript"]
    log, errors = [], []
    slug = demo.lower()

    def open_board(source):
        tab = browser.new_page(viewport={"width": 1620, "height": 1080})
        tab.set_default_timeout(8000)
        tab.on("pageerror", lambda err: errors.append(str(err)))
        tab.goto(url)
        tab.locator("#project-picker").set_input_files(source)
        expect(tab.locator("#status")).to_contain_text("项目已打开")
        discover(tab)
        return tab

    def call(name="canvas_read", **args):
        result = page.evaluate("""async ([name,args])=>{
          const tool=qaTools.find(t=>t.name===name);
          const r=await document.modelContext.executeTool(tool,args);
          return typeof r==="string"?JSON.parse(r):r;
        }""", [name, args])
        receipt = {k: v for k, v in result.items() if k not in ("schemas", "base64")}
        log.append({"tool": name, "detail": args.get("detail"), "count": len(args.get("operations", [])), "result": receipt})
        (OUT / (demo + "-receipts.json")).write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding="utf8")
        assert result["ok"], str(result)[:1200]
        return result

    def commit(revision, operations, label):
        plan = call("canvas_plan", baseRevision=revision, operations=operations, brief=True, retain=True, zoom=1)
        audit = plan["after"]
        assert not audit["incomplete"] and not audit["truncated"] and not audit["total"], audit
        assert call(detail="status")["revision"] == revision
        done = call("canvas_edit", baseRevision=revision, operationId=slug+"-"+label, planId=plan["planId"], brief=True)
        assert done["changed"] and done["scriptTrials"] == plan["scriptTrials"]
        return done

    def face(key, selector=".mc-action"):
        return page.locator('.mc-widget[data-id="' + key + '"]').locator(selector)

    def screenshot(name):
        page.mouse.move(10, 70)
        page.screenshot(path=OUT / (slug + "-" + name + ".png"), animations="disabled")

    def save_as(path):
        page.locator("#file-history > summary").click()
        with page.expect_download() as download:
            page.locator("#project-export").click()
        download.value.save_as(path)

    def expect_order(key, count, unit):
        # A new runtime is published on the first frame after the press.
        for _ in range(30):
            instances = call(detail="runtime", ids=[key])["instances"]
            if instances:
                break
            page.wait_for_timeout(40)
        assert instances and instances[0]["state"] == {"count":count,"unit":unit,"vip":False}, instances

    def sheet(name, times, columns, world, events):
        region = dict(zip(("x", "y", "width", "height"), world))
        result = call("canvas_snapshot", owner="launch", times=times, columns=columns, maxEdge=1920,
                      world=region, events=events, baseRevision=revision)
        path = OUT / (slug + "-" + name + ".png")
        path.write_bytes(base64.b64decode(result["base64"]))
        assert result["times"] == times and call(detail="status")["revision"] == revision
        return path, result

    def studio(key, snippet):
        face(key, ".mc-grip").click()
        panel = page.locator(".mc-panel")
        expect(panel).to_be_visible()
        expect(panel.locator(".mc-studio")).to_be_hidden()
        expect(panel.locator(".mc-open-studio")).to_contain_text("开发工作台")
        assert "运行状态" not in panel.inner_text() and "复用组件" not in panel.inner_text()
        screenshot("properties")
        panel.locator(".mc-open-studio").click()
        code = panel.locator('.mc-code textarea[aria-label="组件脚本"]')
        expect(code).to_be_visible()
        assert snippet in code.input_value() and "instance(" not in code.input_value()
        screenshot("events")
        panel.locator('.mc-studio-nav [data-page="debug"]').click()
        expect(panel.locator(".mc-runtime")).to_be_visible()
        screenshot("debug")

    def seek(t):
        face("scrub", "input").evaluate("""(node,t)=>{
          node.value=t;
          for(const event of ["input","change"])node.dispatchEvent(new Event(event,{bubbles:true}));
        }""", t)
        expect(face("launch")).to_have_text("继续" if t < 60 else "重新播放")

    def component_library():
        page.locator('.mc-studio-nav [data-page="reuse"]').click()
        package = page.locator(".mc-package")
        expect(package.get_by_label("每次增加数量", exact=True)).to_have_value("3")
        expect(package.get_by_label("单价", exact=True)).to_have_value("12")
        screenshot("parameters")
        package.get_by_role("button", name="我的组件").click()
        catalog = page.get_by_role("dialog", name="我的组件")
        expect(catalog.get_by_label("每次增加数量", exact=True)).to_have_value("1")
        expect(catalog.get_by_label("单价", exact=True)).to_have_value("12")
        catalog.get_by_text("组件结构", exact=True).click()
        expect(catalog.get_by_text("内部元素 · 44")).to_be_visible()
        for name in ["内部变量", "事件", "共享代码库"]:
            catalog.locator("summary").filter(has_text=name).click()
        for entry in ["count", "unit", "vip", "加 1 件", "重置", "计价规则"]:
            expect(catalog.locator("li").filter(has_text=entry)).to_be_visible()
        screenshot("structure")
        catalog.get_by_text("脚本", exact=True).click()
        expect(catalog.locator("pre")).to_contain_text("state unit = param.price")
        catalog.get_by_label("每次增加数量", exact=True).fill("4")
        catalog.get_by_label("单价", exact=True).fill("15")
        catalog.get_by_role("button", name="放置", exact=True).click()
        expect(catalog).to_be_hidden()
        placed = page.locator(".mc-action").filter(has_text="加 4 件")
        expect(placed).to_be_visible()
        key = placed.evaluate("el => el.closest('.mc-widget').dataset.id")
        placed.click()
        expect_order(key, 4, 15)
        screenshot("placed")
        return key

    def standalone_parameters():
        page.get_by_text("修改参数", exact=True).click()
        package = page.locator(".mc-package")
        expect(package.get_by_label("每次增加数量", exact=True)).to_have_value("4")
        expect(package.get_by_label("单价", exact=True)).to_have_value("15")
        expect(package.get_by_text("转为独立脚本", exact=True)).to_have_count(0)
        screenshot("placed-parameters")
        return package

    page = open_board({"name": title+".mgcanvas", "mimeType": "application/json", "buffer": json.dumps({
        "format": "mg-canvas.project", "version": 3, "id": slug, "objects": []
    }).encode()})
    before = call(detail="status", ops=["defineComponent", "insertComponent", "inspectProgram", "setEvent", "previewScript"])
    assert before["board"]["objectCount"] == 0 and before["board"]["id"] == slug
    made = commit(before["revision"], ops, "create")
    revision = made["revision"]
    probes = made["appReports"]
    print(demo, "objects", made["added"], "steps", [trial["checkedSteps"] for trial in made["scriptTrials"]], flush=True)
    call("canvas_view", baseRevision=revision, action="fit")
    assert not call("canvas_media")["entries"]
    screenshot("initial")
    save_as(project)
    page.close()

    page = open_board(project)
    status = call(detail="status")
    revision = status["revision"]
    assert status["board"]["objectCount"] == made["added"]
    check = call("canvas_plan", baseRevision=revision, trialsOnly=True, operations=trials)
    assert check["scriptTrials"] == made["scriptTrials"]
    call("canvas_view", baseRevision=revision, action="fit")
    if demo == "Counter-09":
        assert probes[0]["components"][0]["ids"] == ["counter", "counterB"]
        assert probes[0]["components"][0]["labels"] == {"step":"每次增加数量", "price":"单价"}
        assert probes[0]["components"][0]["parameters"] == {"step":1, "price":12}
        assert probes[1]["definition"] == "计价器" and not probes[1]["legacy"]
        assert probes[2]["owners"][0]["id"] == "counter"
        # Place a third order using only the saved name and its two local values.
        third = commit(revision, [
            {"op":"insertComponent", "name":"计价器", "newId":"counterC", "parameters":{"step":2,"price":20}},
            {"op":"inspectProgram", "id":"counterC"},
            {"op":"previewScript", "id":"counterC", "checksOnly":True, "steps":[
                {"event":"press", "expect":{"state":{"count":2,"unit":20},"objects":{"@due":{"text":"¥ 40.00"}}}},
                {"event":"@price", "value":"18", "expect":{"objects":{"@due":{"text":"¥ 36.00"}}}},
                {"event":"@price", "value":"default", "expect":{"objects":{"@due":{"text":"¥ 40.00"}}}},
                {"event":"reset", "expect":{"state":{"count":0,"unit":20}}}
            ]}
        ], "place-third")
        assert third["appReports"][0]["parameters"] == {"step":2,"price":20}
        call("canvas_view", baseRevision=third["revision"], action="fit")
        expect(face("counterC")).to_have_text("加 2 件")
        face("counterC").click()
        minus = next(event["target"] for event in third["appReports"][0]["events"] if event["event"] == "less")
        expect(face(minus)).to_be_enabled()
        expect_order("counterC", 2, 20)
        screenshot("third")
        call("canvas_history", baseRevision=third["revision"], operationId="remove-third", action="undo")
        revision = call(detail="status")["revision"]
        call("canvas_view", baseRevision=revision, action="fit")
        # No dependency on the original placement, even when it is removed.
        removed = commit(revision, [{"op":"remove", "id":"counter"}, trials[1]], "remove")
        call("canvas_history", baseRevision=removed["revision"], operationId="restore-counter", action="undo")
        revision = call(detail="status")["revision"]
        local = commit(revision, [
            {"op":"setEvent", "id":"counterB", "event":"press", "body":"set count = count + 5"},
            {"op":"inspectComponents", "name":"计价器"},
            {"op":"previewScript", "id":"counterB", "checksOnly":True,
             "steps":[{"event":"press","expect":{"state":{"count":5}}}]}, trials[0]
        ], "customize")
        assert local["appReports"][0]["components"][0]["ids"] == ["counter"]
        call("canvas_history", baseRevision=local["revision"], operationId="restore-link", action="undo")
        revision = call(detail="status")["revision"]
        face("counter").click()
        face("price", "select").select_option("18")
        face("counterB").click()
        face("counterB").click()
        member = next(event["target"] for event in probes[1]["events"] if event["event"] == "member")
        face(member, "input").check()
        expect(face(member, "input")).to_be_checked()
        live = call(detail="runtime", ids=["counter","counterB"])
        states = {row["id"]:row["state"] for row in live["instances"]}
        assert states == {"counter":{"count":1,"unit":18,"vip":False},"counterB":{"count":6,"unit":12,"vip":True}}, live
        assert call(detail="status")["revision"] == revision
        screenshot("orders")
        studio("counterB", "param.step")
        placed = component_library()
        standalone_parameters()
        copy = OUT / "standalone.mgcanvas"
        save_as(copy)
        page.close()
        page = open_board(copy)
        call("canvas_view", baseRevision=call(detail="status")["revision"], action="fit")
        face(placed, ".mc-grip").click()
        package = standalone_parameters()
        package.get_by_label("每次增加数量", exact=True).fill("5")
        package.get_by_label("单价", exact=True).fill("17")
        package.get_by_role("button", name="更新本组件参数").click()
        expect(face(placed)).to_have_text("加 5 件")
        face(placed).click()
        expect_order(placed, 5, 17)
        screenshot("edited")
    else:
        assert probes[0]["libraries"] == ["晨星遥测", "回收提示"]
        assert len(probes[1]["attachments"]) == 4 and probes[2]["owners"][0]["id"] == "launch"
        events = [{"event":"scenario","value":"手动回收"},{"event":"deploy","time":38}]
        sheet("flight", [0, 13, 17, 24, 30, 41, 49, 58], 2, [398,94,1086,635], events)
        opening = sheet("canopy", [30, 38, 39, 40, 41, 43], 3, [1110,72,360,445], events)
        nose = locate(*opening, "F58021", 5)
        canopy = locate(*opening, "FA4C36", 5)
        assert nose[0]["bounds"] and 115 <= nose[0]["bounds"]["top"] <= 130
        assert not canopy[1]["pixels"] and all(v["bounds"]["top"] >= 105 for v in canopy[2:])
        landing = sheet("feet", [49, 59], 2, [504,548,150,112], events)
        pads = locate(*landing, "FFDB59", 5)
        assert all(abs(v["bounds"]["bottom"]-618) <= .6 for v in pads), pads
        assert not call(detail="runtime", ids=["launch"])["instances"]
        face("scenario","select").select_option("手动回收")
        face("launch").click()
        expect(face("launch")).to_have_text("暂停")
        face("launch").click()
        seek(24)
        screenshot("separation")
        seek(38)
        expect(face("deploy")).to_be_enabled()
        face("deploy").click()
        expect(face("deploy")).to_be_disabled()
        seek(41)
        screenshot("return")
        live = call(detail="runtime", ids=["launch"], fields=["opened"])
        assert live["instances"][0]["state"]["opened"] == 38
        sheet("standard", [5, 14, 24, 46], 2, [398,94,1086,635], [])
        assert call(detail="runtime", ids=["launch"], fields=["opened"])["instances"] == live["instances"]
        face("record").click()
        assert "手动回收" in call(detail="full", ids=["log"])["objects"][0]["object"]["text"]
        call("canvas_history", baseRevision=call(detail="status")["revision"], operationId="undo-log", action="undo")
        assert call(detail="full", ids=["log"])["objects"][0]["object"]["text"] == "尚未记录"
        seek(60)
        screenshot("finish")
        studio("launch", "frame.attach")
    assert not errors, errors
    page.close()
    print(demo, "verified export, replay, controls and studio", flush=True)
    return project


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fixtures", action="store_true", help="Update the two example files after verification")
    args = parser.parse_args()
    subprocess.run(["node", "scripts/studio-demo/plan.mjs"], cwd=ROOT, check=True)
    with serve() as url, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--enable-blink-features=WebMCP"])
        try:
            counter = build(browser, url, "Counter-09", "打包计价")
            dawn = build(browser, url, "Dawn-09", "晨星 09")
        finally:
            browser.close()
    if args.fixtures:
        for project in (counter, dawn):
            shutil.copyfile(project, ROOT / "docs/fixtures" / project.name)
