"""Build, operate, copy, ungroup and transfer the native JS checkout in Chrome WebMCP."""
import argparse
import json
import runpy
import shutil
import subprocess
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/studio-js"
sys.path.insert(0,str(ROOT / "scripts"))
clipboard_hook = runpy.run_path(str(ROOT / "scripts/check-react-clipboard.py"))["HOOK"]
serve = runpy.run_path(str(ROOT / "scripts/check-interactions-browser.py"))["serve"]
discover = runpy.run_path(str(ROOT / "scripts/check-canvas-tools-browser.py"))["discover_native"]


def blank(key):
    return {"name": key+".mgcanvas", "mimeType":"application/json", "buffer":json.dumps({
        "format":"mg-canvas.project","version":3,"id":key,"objects":[]
    }).encode()}


def build(ctx, url):
    ctx.add_init_script(clipboard_hook)
    fixture = OUT / "Counter-10.mgcanvas"
    project = OUT / "Counter-10-orders.mgcanvas"
    ops = json.loads((OUT / "Counter-10.json").read_bytes())
    logs, errors = [], []

    def open_board(source):
        tab = ctx.new_page()
        tab.on("pageerror", lambda exc: errors.append(str(exc)))
        tab.set_default_timeout(6500)
        tab.goto(url)
        tab.locator("#project-picker").set_input_files(source)
        expect(tab.locator("#status")).to_contain_text("项目已打开")
        discover(tab)
        return tab

    def call(name="canvas_read", **args):
        result = page.evaluate("""async ([name,args])=>{
          const r=await document.modelContext.executeTool(qaTools.find(t=>t.name===name),args);
          return typeof r==="string"?JSON.parse(r):r;
        }""", [name,args])
        assert result["ok"], str(result)[:1200]
        if name != "canvas_read" or args.get("detail") != "status":
            logs.append(dict(tool=name, detail=args.get("detail"), count=len(args.get("operations", [])),
                             result={k:v for k,v in result.items() if k not in ("schemas","base64")}))
            (OUT / "Counter-10-receipts.json").write_text(json.dumps(logs,ensure_ascii=False,indent=2),encoding="utf8")
        return result

    def revision():
        return call(detail="status")["revision"]

    def fit():
        return call("canvas_view", action="fit",baseRevision=revision())["viewport"]

    def snapshot(label):
        page.mouse.move(2,60)
        page.screenshot(path=OUT / ("counter-10-"+label+".png"),animations="disabled")

    def edit(operations,label):
        rev = revision()
        plan = call("canvas_plan",baseRevision=rev,operations=operations,retain=True,brief=True,zoom=1)
        assert revision()==rev
        result = call("canvas_edit",baseRevision=rev,operationId="counter10-"+label,planId=plan["planId"],brief=True)
        assert result["changed"]
        return plan

    def undo(label):
        call("canvas_history",baseRevision=revision(),operationId="counter10-undo-"+label,action="undo")

    def save(path):
        page.locator("#file-history > summary").click()
        with page.expect_download() as download:
            page.locator("#project-export").click()
        download.value.save_as(path)

    def face(key, selector=".mc-action"):
        return page.locator(f'.mc-widget[data-id="{key}"]').locator(selector)

    def inspect(*ids):
        return call("canvas_plan",baseRevision=revision(),brief=True,operations=[
            {"op":"inspectAutomation","id":key,"includeValues":True} for key in ids
        ])["appReports"]

    def text_of(key):
        return call(detail="full",ids=[key])["objects"][0]["object"]["text"]

    def point(view,x,y):
        canvas=page.locator("#canvas").bounding_box()
        return (canvas["x"]+view["offset"]["x"]+view["zoom"]*x,
                canvas["y"]+view["offset"]["y"]+view["zoom"]*y)

    def fill(key, n):
        number=face(key,"input")
        old=revision()
        number.fill(str(n))
        number.press("Tab")
        for _ in range(40):
            if revision()!=old:
                return
            page.wait_for_timeout(50)
        snapshot("field")
        raise AssertionError("Number change did not commit · "+key)

    def click(key):
        before = revision()
        face(key).click()
        for _ in range(48):
            if revision()!=before:
                return
            page.wait_for_timeout(40)
        snapshot("unchanged")
        raise AssertionError("No event result for "+key+": "+page.locator("#status").inner_text())

    page = open_board(blank("counter-10"))
    assert call(detail="status", ops=["setVariables","setJSModule","setProgram","defineComponent","insertComponent"])["board"]["objectCount"]==0
    plan = edit(ops,"create")
    assert plan["after"]["total"]==0, plan["after"]
    fit()
    expect(face("counter")).to_have_text("加 1 件")
    snapshot("initial")
    save(fixture)
    page.close()

    page = open_board(fixture)
    fit()
    add_b = page.get_by_role("button",name="加 3 件",exact=True)
    expect(add_b).to_be_visible()
    button = add_b.evaluate("el=>el.closest('.mc-widget').dataset.id")
    first, second = inspect("counter",button)
    assert first["parent"] != second["parent"] and second["refs"]["due"] != "due"
    cart = second["parent"]
    due = second["refs"]["due"]
    assert inspect(cart)[0]["parent"]=="orderB"
    click("counter")
    click(button)
    click(button)
    assert text_of("due")=="¥ 12.00" and text_of(due)=="¥ 72.00"
    member = next(item["id"] for item in inspect(cart)[0]["members"] if item.get("name")=="会员九折")
    face(member,"input").check()
    expect(face(member,"input")).to_be_checked()
    assert text_of(due)=="¥ 64.80"
    snapshot("orders")
    save(project)
    page.close()

    page = open_board(project)
    fit()
    one,two = inspect("cart",cart)
    assert one["data"]=={"count":1,"vip":False} and two["data"]=={"count":6,"vip":True}, (one,two)
    assert text_of("due")=="¥ 12.00" and text_of(due)=="¥ 64.80"
    edit([{"op":"ungroup","groupId":cart}],"ungroup")
    assert inspect(button)[0]["parent"]==cart
    click(button)
    assert text_of(due)=="¥ 97.20" and text_of("due")=="¥ 12.00"
    snapshot("ungroup")
    undo("last-add")
    undo("ungroup")
    edit([{"op":"insertComponent","name":"打包计价器","newId":"orderC","x":1120,"y":126},
                  {"op":"setVariables","id":"orderC","data":{"step":4,"price":15,"caption":"加 4 件"}}],"place")
    fit()
    add = page.get_by_role("button",name="加 4 件",exact=True)
    expect(add).to_be_visible()
    key = add.evaluate("el=>el.closest('.mc-widget').dataset.id")
    click(key)
    assert text_of(inspect(key)[0]["refs"]["due"])=="¥ 60.00"
    assert text_of("due")=="¥ 12.00" and text_of(due)=="¥ 64.80"
    snapshot("third")
    fill("price",18)
    assert text_of("due")=="¥ 18.00"
    fill("step",2)
    expect(face("counter")).to_have_text("加 2 件")
    click("counter")
    assert text_of("due")=="¥ 54.00"
    assert text_of(due)=="¥ 64.80"
    view=fit()
    page.mouse.move(*point(view,626,145))
    page.mouse.down()
    page.mouse.move(*point(view,626,226),steps=12)
    page.mouse.up()
    shifted=call(detail="full",ids=["orderB"])["objects"][0]["object"]
    assert shifted["at"]["y"]>185,shifted
    assert inspect(cart)[0]["parent"]=="orderB"
    click(button)
    assert text_of(due)=="¥ 97.20" and text_of("due")=="¥ 54.00"
    snapshot("drag")
    page.close()

    page=open_board(project)
    page.mouse.click(*point(fit(),66,145))
    clipboard=page.evaluate("qaCopy()")
    assert "data-mgcanvas-clipboard" in clipboard.get("html","")
    page.keyboard.press("Control+d")
    expect(page.get_by_role("button",name="加 1 件",exact=True)).to_have_count(2)
    duplicated=page.get_by_role("button",name="加 1 件",exact=True).evaluate_all(
        "els=>els.map(el=>el.closest('.mc-widget').dataset.id)")
    duplicate=next(key for key in duplicated if key!="counter")
    data=inspect(duplicate)[0]
    assert data["parent"]!="cart" and data["refs"]["due"]!="due",data
    clone=data["refs"]["due"]
    assert text_of(clone)=="¥ 12.00"
    click(duplicate)
    assert text_of(clone)=="¥ 24.00" and text_of("due")=="¥ 12.00"
    snapshot("duplicate")
    page.close()

    page=open_board(blank("counter-transfer"))
    edit([{"op":"setVariables","data":{"currency":"€"}},
          {"op":"setJSModule","name":"checkout","source":"export const wrong = 1"}],"foreign")
    page.locator("#canvas").focus()
    assert page.evaluate("p=>qaPaste(p)",{"plain":clipboard["text"],"html":clipboard["html"]})
    fresh=page.get_by_role("button",name="加 1 件",exact=True)
    expect(fresh).to_be_visible()
    fit()
    copied=fresh.evaluate("el=>el.closest('.mc-widget').dataset.id")
    moved=inspect(copied)[0]
    assert moved["refs"]["due"]!="due"
    assert text_of(moved["refs"]["due"])=="¥ 12.00"
    click(copied)
    assert text_of(moved["refs"]["due"])=="€ 24.00"
    snapshot("cross-board")
    save(OUT / "Counter-10-transfer.mgcanvas")
    page.close()
    page=open_board(OUT / "Counter-10-transfer.mgcanvas")
    fit()
    click(copied)
    assert text_of(moved["refs"]["due"])=="€ 36.00"
    assert not errors,errors
    print("Counter-10 passed live build, event handlers, saved orders, ungroup, undo, three desks, drag, Ctrl+D, cross-board paste, module collision and reopen", flush=True)
    page.close()
    return fixture


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--fixtures",action="store_true")
    args=parser.parse_args()
    subprocess.run(["node","scripts/studio-js/counter.mjs"],cwd=ROOT,check=True)
    with serve() as url,sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True,args=["--enable-blink-features=WebMCP"])
        try:
            with browser.new_context(viewport={"width":1620,"height":1080}) as ctx:
                project=build(ctx,url)
        finally:
            browser.close()
    if args.fixtures:
        shutil.copyfile(project,ROOT / "docs/fixtures" / project.name)
