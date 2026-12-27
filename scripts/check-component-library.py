"""Exercise the complete specialized component library offline. Run after npm run build."""
from datetime import date, timedelta
from pathlib import Path
import json
import re
import runpy
import subprocess
import sys
import tempfile
from playwright.sync_api import expect, sync_playwright
from workspace_browser_controls import professional_context, history_action

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"dist/qa/controls-plus"


def run(*args):
    return json.loads(subprocess.check_output(args,cwd=ROOT,encoding="utf8"))


def widget(page, key):
    return page.locator(f'.mc-widget[data-id="{key}"]')


def face(page, key):
    return widget(page, key).locator(".mc-face")


def saved(page, key, value):
    page.wait_for_function("""async ([id, expected]) => {
        const result = await mgCanvasTools.callTool('canvas_read', {detail: 'full', ids: [id]});
        return (result.structuredContent.objects[0].object.interaction.value ?? '') === expected;
    }""", arg=[key, str(value)], polling=80)


def inputs(page):
    def field(key):
        return face(page, key).locator("input").first

    search = field("search")
    expect(search).to_have_attribute("type", "search")
    search.fill("交互验收")
    search.press("Enter")
    saved(page, "search", "交互验收")
    face(page, "search").locator(".mc-clear").click()
    saved(page, "search", "")
    expect(search).to_be_focused()

    for key, value in [("email", "demo@example.com"), ("url", "https://example.org/boards"),
                       ("tel", "+1 202-555-0100"), ("time", "16:45"),
                       ("datetime", "2027-01-17T10:30"), ("month", "2027-04"), ("week", "2027-W06")]:
        entry = field(key)
        expect(entry).to_have_attribute("type", "datetime-local" if key == "datetime" else key)
        if key in ("email", "url"):
            entry.fill("not-an-address")
            assert not entry.evaluate("n=>n.validity.valid"), key
        entry.fill(value)
        entry.blur()
        saved(page, key, value)

    picker = face(page, "color").locator('input[type="color"]')
    hex_field = face(page, "color").locator('input[type="text"]')
    hex_field.fill("#25a")
    hex_field.press("Enter")
    saved(page, "color", "#2255AA")
    expect(picker).to_have_value("#2255aa")
    picker.fill("#aabbcc")
    saved(page, "color", "#AABBCC")
    expect(hex_field).to_have_value("#AABBCC")

    # Exercise a local example only, including leading zeroes and keyboard navigation.
    digits = face(page, "otp").locator("input")
    expect(digits).to_have_count(6)
    digits.first.focus()
    page.keyboard.type("012")
    saved(page, "otp", "")
    expect(digits.nth(3)).to_be_focused()
    page.keyboard.press("Backspace")
    expect(digits.nth(2)).to_be_focused()
    page.keyboard.type("2345")
    saved(page, "otp", "012345")
    digits.last.press("ArrowLeft")
    expect(digits.nth(4)).to_be_focused()
    digits.nth(4).press("Home")
    expect(digits.first).to_be_focused()
    digits.first.click()
    page.keyboard.type("9")
    saved(page, "otp", "912345")

    draft = field("tags")
    draft.fill("复核")
    draft.evaluate("""n=>n.dispatchEvent(new KeyboardEvent('keydown',
        {key:'Enter',isComposing:true,bubbles:true,cancelable:true}))""")
    expect(face(page, "tags").locator(".mc-chip")).to_have_count(2)
    draft.press("Enter")
    saved(page, "tags", "设计、开发、复核")
    expect(draft).to_be_focused()
    draft.fill("设计")
    draft.press("Enter")
    expect(face(page, "tags").locator(".mc-chip")).to_have_count(3)
    draft.press("Backspace")
    saved(page, "tags", "设计、开发")
    expect(face(page, "tags").locator(".mc-chip")).to_have_count(2)
    draft.fill("交付")
    draft.blur()
    saved(page, "tags", "设计、开发、交付")
    expect(face(page, "tags").locator(".mc-chip")).to_have_count(3)
    draft.press("ArrowLeft")
    expect(face(page, "tags").locator(".mc-chip button").last).to_be_focused()
    page.keyboard.press("Delete")
    saved(page, "tags", "设计、开发")
    expect(face(page, "tags").locator(".mc-chip")).to_have_count(2)

    text = face(page, "count").locator("textarea")
    text.fill("图😀")
    expect(face(page, "count").locator("small")).to_have_text(re.compile(r"^2\b"))
    text.press("Control+Enter")
    saved(page, "count", "图😀")
    code = face(page, "code").locator("textarea")
    expect(code).to_have_css("font-family", re.compile("monospace"))
    snippet = "let total = 3\n  // 仅示例"
    code.fill(snippet)
    code.press("Control+Enter")
    saved(page, "code", snippet)


def required_multi(page):
    # Configure four live instances with the same last remaining selection.
    ids=["multisegmentedcolumn","multisegmented","dropdown","transfer"]
    def read():
        return page.evaluate("""async ids => {
            const data=(await mgCanvasTools.callTool("canvas_read",{detail:"full",ids})).structuredContent;
            return {revision:data.revision, configs:Object.fromEntries(
                data.objects.map(({object})=>[object.id,object.interaction]))};
        }""",ids)
    result=page.evaluate("""async ({revision,configs}) => {
        const operations=Object.entries(configs).map(([id,c])=>({
            op:"configureInteraction",id,config:{...c,value:"设计",settings:{...c.settings,
                variant:id==="multisegmentedcolumn"?"default":c.settings.variant,required:true}}
        }));
        return (await mgCanvasTools.callTool("canvas_edit",{
            operationId:"required-multi-test",baseRevision:revision,operations
        })).structuredContent;
    }""",read())
    assert result["ok"],result
    normal,segmented,dropdown,transfer=[widget(page, key) for key in ids]
    expect(normal.locator(".mc-options")).to_be_visible()
    before=read()
    for control in [normal,segmented]:
        last=control.get_by_label("设计")
        last.click()
        expect(last).to_be_checked()
        last.press("Space")
        expect(last).to_be_checked()
    expect(transfer.get_by_role("button",name="移出设计")).to_be_disabled()
    remove=dropdown.get_by_role("button",name="移除设计")
    expect(remove).to_be_disabled()
    search=dropdown.get_by_role("combobox")
    search.click()
    selected=dropdown.get_by_role("option",name="设计")
    selected.click()
    expect(selected).to_have_attribute("aria-selected","true")
    search.press("Backspace")
    expect(selected).to_have_attribute("aria-selected","true")
    search.press("Escape")
    expect(remove).to_be_disabled()
    assert read()==before, "A rejected deselection must not mutate the document or its revision"
    for control in [normal,segmented]:
        control.get_by_label("开发").check()
        control.get_by_label("设计").uncheck()
    transfer.get_by_role("button",name="移入开发").click()
    transfer.get_by_role("button",name="移出设计").click()
    search.click()
    dropdown.get_by_role("option",name="开发").click()
    expect(remove).to_be_enabled()
    search.press("Escape")
    remove.click()
    expect(dropdown.get_by_role("button",name="移除开发")).to_be_disabled()
    assert {c["value"] for c in read()["configs"].values()}=={"开发"}


def choices(page):
    def popup(key):
        return widget(page, key).get_by_role("listbox")

    combo=widget(page, "combobox").get_by_role("combobox")
    expect(combo).to_have_value("设计")
    combo.click()
    expect(popup("combobox")).to_be_visible()
    # The list must be in the top layer and anchored in screen pixels after zoom.
    anchor=widget(page, "combobox").locator(".mc-picker").bounding_box()
    box=popup("combobox").bounding_box()
    assert min(abs(box["y"]-anchor["y"]-anchor["height"]),abs(box["y"]+box["height"]-anchor["y"]))<6
    assert popup("combobox").evaluate("""n=>{
        const b=n.getBoundingClientRect();
        return n.contains(document.elementFromPoint(b.x+25,b.y+b.height-14));
    }""")
    combo.fill("没有此项")
    expect(popup("combobox")).to_contain_text("没有匹配")
    combo.press("Enter")
    expect(combo).to_have_attribute("aria-expanded","true")
    combo.press("Escape")
    expect(combo).to_have_value("设计")
    combo.fill("开")
    expect(popup("combobox").get_by_role("option")).to_have_count(1)
    combo.press("Enter")
    expect(combo).to_have_value("开发")
    combo.click()
    combo.press("Home")
    combo.press("ArrowDown")
    combo.press("Enter")
    expect(combo).to_have_value("设计")
    combo.click()
    popup("combobox").get_by_role("option",name="验收").click()
    expect(combo).to_have_value("验收")
    widget(page, "combobox").get_by_role("button",name="清空选择").click()
    expect(combo).to_have_value("")
    widget(page, "combobox").get_by_role("button",name="展开选项").click()
    popup("combobox").get_by_role("option",name="设计").click()
    expect(combo).to_have_value("设计")
    listing=widget(page, "listbox").get_by_role("listbox")
    listing.select_option(label="计划")
    expect(listing).to_have_value("计划")
    tabs=widget(page, "tabs")
    tabs.get_by_role("tab",name="设计").press("ArrowRight")
    expect(tabs.get_by_role("tab",name="开发")).to_have_attribute("aria-selected","true")
    tabs.get_by_role("tab",name="开发").press("End")
    expect(tabs.get_by_role("tab",name="验收")).to_have_attribute("aria-selected","true")
    for key,current in [("steps","step"),("breadcrumb","page")]:
        group=widget(page, key)
        first=group.get_by_role("button",name="计划")
        first.click()
        expect(first).to_have_attribute("aria-current",current)
        first.press("ArrowRight")
        page.keyboard.press("Enter")
        expect(group.get_by_role("button",name="设计")).to_have_attribute("aria-current",current)
    picker=widget(page, "dropdown")
    search=picker.get_by_role("combobox")
    search.click()
    search.fill("计")
    search.press("Enter")
    expect(picker.get_by_role("button",name="移除计划")).to_be_visible()
    expect(popup("dropdown")).to_be_visible()
    popup("dropdown").get_by_role("option",name="验收").click()
    expect(picker.get_by_role("button",name="移除验收")).to_be_visible()
    search.press("Escape")
    picker.get_by_role("button",name="移除设计").click()
    expect(picker.get_by_role("button",name="移除设计")).to_have_count(0)
    search.press("Backspace")
    expect(picker.get_by_role("button",name="移除验收")).to_have_count(0)
    search.press("Escape")
    transfer=widget(page, "transfer")
    transfer.get_by_role("button",name="移入计划").click()
    expect(transfer.get_by_role("button",name="移出计划")).to_be_visible()
    transfer.get_by_role("button",name="移出计划").press("Enter")
    expect(transfer.get_by_role("button",name="移入计划")).to_be_visible()
    radio=widget(page, "radiosegmented")
    radio.get_by_label("计划").check()
    expect(radio.locator("input:checked")).to_have_count(1)
    radio.get_by_label("计划").press("ArrowRight")
    expect(radio.get_by_label("设计")).to_be_checked()
    multi=widget(page, "multisegmented")
    multi.get_by_label("计划").check()
    expect(multi.locator("input:checked")).to_have_count(3)
    multi.get_by_label("验收").press("Space")
    expect(multi.locator("input:checked")).to_have_count(4)
    tree=widget(page, "tree")
    east=tree.get_by_role("treeitem",name="华东")
    expect(east).to_have_attribute("aria-expanded","true")
    east.press("ArrowLeft")
    expect(east).to_have_attribute("aria-expanded","false")
    south=tree.get_by_role("treeitem",name="华南")
    south.press("ArrowRight")
    expect(south).to_have_attribute("aria-expanded","true")
    tree.get_by_role("treeitem",name="深圳").click()
    leaf=tree.get_by_role("treeitem",name="南山")
    leaf.click()
    expect(leaf).to_have_attribute("aria-selected","true")
    levels=widget(page, "cascader").locator("select")
    expect(levels).to_have_count(3)
    levels.nth(0).select_option(label="华南")
    expect(levels).to_have_count(2)
    levels.nth(1).select_option(label="广州")
    levels.nth(2).select_option(label="天河")
    expect(levels.nth(2).locator("option:checked")).to_have_text("天河")
    combo.press("F2")
    panel=page.locator(".mc-panel")
    state=panel.get_by_label("状态",exact=True)
    state.select_option("readOnly")
    expect(combo).not_to_be_editable()
    combo.click()
    expect(combo).to_have_attribute("aria-expanded","false")
    state.select_option("disabled")
    expect(combo).to_be_disabled()
    state.select_option("normal")
    expect(combo).to_be_enabled()
    panel.get_by_role("button",name="关闭组件属性").click()
    assert not page.locator(".mc-pick-list:popover-open").count()
    required_multi(page)


def indicators(page):
    for kind in ("rating", "hearts"):
        scores = face(page, kind).get_by_role("radio")
        expect(scores).to_have_count(5)
        expect(scores.nth(2)).to_be_checked()
        scores.last.click()
        saved(page, kind, 5)
        expect(scores.last).to_be_checked()
        scores.last.press("ArrowLeft")
        saved(page, kind, 4)
        expect(scores.nth(3)).to_be_checked()
        scores.nth(2).click()
        saved(page, kind, 3)
        expect(scores.nth(2)).to_be_checked()
        scores.nth(2).click()
        saved(page, kind, 0)
        expect(face(page, kind).locator("input:checked")).to_have_count(0)
        scores.nth(2).click()
        saved(page, kind, 3)

    pages = face(page, "pagination")
    current = pages.locator('[aria-current="page"]')
    expect(current).to_have_text("3")
    pages.get_by_role("button", name="下一页").click()
    expect(current).to_have_text("4")
    current.press("End")
    saved(page, "pagination", 12)
    expect(current).to_have_text("12")
    expect(pages.get_by_role("button", name="下一页")).to_be_disabled()
    current.press("Home")
    expect(pages.get_by_role("button", name="上一页")).to_be_disabled()
    pages.get_by_role("button", name="第 3 页", exact=True).click()
    expect(current).to_have_text("3")

    pager = face(page, "pager")
    field = pager.get_by_role("spinbutton")
    field.fill("12")
    field.press("Enter")
    saved(page, "pager", 12)
    expect(pager.get_by_role("button", name="下一页")).to_be_disabled()
    pager.get_by_role("button", name="上一页").click()
    expect(field).to_have_value("11")
    field.fill("3")
    field.press("Enter")
    expect(field).to_have_value("3")

    marked = face(page, "ticks")
    marked.locator(".mc-marks button").last.click()
    saved(page, "ticks", 100)
    expect(marked.get_by_role("slider")).to_have_value("100")
    expect(marked.locator("output")).to_contain_text("100")
    vertical = face(page, "vertical").get_by_role("slider")
    expect(vertical).to_have_attribute("aria-orientation", "vertical")
    rect = vertical.bounding_box()
    assert rect["height"] > rect["width"] * 2, rect
    vertical.press("End")
    saved(page, "vertical", 100)
    expect(vertical).to_have_value("100")
    vertical.press("ArrowDown")
    saved(page, "vertical", 99)
    vertical.press("ArrowUp")
    expect(vertical).to_have_value("100")

    for kind in ("dashboard", "striped"):
        expect(face(page, kind).locator("progress")).to_have_attribute("value", "68")
        expect(face(page, kind).locator(".mc-amount")).to_have_text("68%")
    expect(face(page, "dashboard").locator(".mc-gauge path")).to_have_count(2)
    expect(face(page, "badge").locator(".mc-indicator-text")).to_be_visible()
    expect(face(page, "alert").get_by_role("status")).to_be_visible()
    expect(face(page, "avatar").locator(".mc-avatar")).to_be_visible()
    expect(face(page, "spinner").locator(".mc-spinner")).to_be_visible()
    expect(face(page, "skeleton").locator(".mc-bones i")).to_have_count(3)
    expect(face(page, "statistic").locator(".mc-indicator-text")).to_be_visible()

    disclosure = face(page, "collapse").locator("button[aria-expanded]")
    content = face(page, "collapse").locator(".mc-indicator-text")
    expect(content).to_be_hidden()
    disclosure.click()
    expect(content).to_be_visible()
    expect(disclosure).to_have_attribute("aria-expanded", "true")
    disclosure.press("Enter")
    expect(content).to_be_hidden()


def actions(page):
    for key in ["buttondashed","buttonlink","buttonround","buttonleading","buttonicon"]:
        button=widget(page,key).locator(".mc-action")
        expect(button).to_have_attribute("aria-pressed","false")
        button.click()
        expect(button).to_have_attribute("aria-pressed","true")
        button.press("Space")
        expect(button).to_have_attribute("aria-pressed","false")
    for key in ["checkboxtile","checkboxchip","switchios","switchcheck","tasktile","taskchip"]:
        before=widget(page,key).locator("input").is_checked()
        widget(page,key).locator(".mc-toggle").click()
        expect(widget(page,key).locator("input")).to_be_checked(checked=not before)
    dates=widget(page,"periods")
    dates.get_by_role("button",name="近 7 天").click()
    today=date.today()
    expect(dates.locator("input").first).to_have_value(str(today-timedelta(days=6)))
    expect(dates.locator("input").last).to_have_value(str(today))
    dates.get_by_role("button",name="清空").click()
    expect(dates.locator("input").first).to_have_value("")
    expect(dates.locator("input").last).to_have_value("")
    widget(page,"today").get_by_role("button",name="今天").click()
    expect(widget(page,"today").locator("input")).to_have_value(str(today))
    for key in ["formdashed","formlink","formround","formleading","formicon"]:
        widget(page,key).locator(".mc-action").click()
        dialog=page.get_by_role("dialog")
        expect(dialog).to_be_visible()
        expect(dialog.locator('input[type=email]')).to_have_count(1)
        dialog.get_by_role("button",name="取消",exact=True).click()
        expect(dialog).to_have_count(0)
    assert page.locator(".mc-timeline li").count()==3
    assert page.locator(".mc-empty-icon").is_visible()


def states(page):
    half=widget(page,"statemixed").get_by_role("checkbox")
    assert half.evaluate("n=>n.indeterminate")
    half.check()
    expect(half).to_be_checked()
    assert not half.evaluate("n=>n.indeterminate")
    half.press("Control+z")
    expect(half).to_have_js_property("indeterminate",True)
    colors=set()
    for state in ["info","success","warning","error"]:
        item=widget(page,"state"+state)
        message=item.get_by_role("status")
        expect(message).to_be_visible()
        colors.add(message.evaluate("n=>getComputedStyle(n).color"))
        expect(item.locator("input")).to_be_enabled()
    assert len(colors)==4,colors
    expect(widget(page,"stateerror").locator("input")).to_have_attribute("aria-invalid","true")
    expect(widget(page,"stateloading").locator("input")).to_be_disabled()
    expect(widget(page,"stateloading").locator(".mc-face")).to_have_attribute("aria-busy","true")
    expect(widget(page,"statereadOnly").locator("input")).to_have_attribute("readonly","")
    expect(widget(page,"statedisabled").locator("input")).to_be_disabled()
    expect(widget(page,"staterequired").locator("input")).to_have_attribute("aria-required","true")
    for key,size in [("large",16),("small",12)]:
        expect(widget(page,"state"+key).locator("input")).to_have_css("font-size",str(size)+"px")
    field=widget(page,"email").locator("input")
    field.fill("bad")
    field.press("Enter")
    expect(field).to_have_attribute("aria-invalid","true")
    field.press("Escape")
    expect(field).to_have_value("hello@example.org")
    widget(page,"buttonicon").locator(".mc-action").press("F2")
    panel=page.locator(".mc-panel")
    expect(panel).to_be_visible()
    feedback=panel.get_by_label("反馈",exact=True)
    feedback.select_option("loading")
    item=widget(page,"buttonicon")
    expect(item.locator(".mc-action")).to_be_disabled()
    panel.get_by_label("反馈文字",exact=True).fill("处理中")
    panel.get_by_label("反馈文字",exact=True).press("Enter")
    expect(item.get_by_role("status")).to_have_text("处理中")
    feedback.select_option("none")
    expect(item.locator(".mc-action")).to_be_enabled()
    panel.get_by_label("图标",exact=True).select_option("save")
    panel.get_by_label("字号",exact=True).select_option("large")
    expect(item).to_have_attribute("data-size","large")
    panel.get_by_role("button",name="关闭组件属性").click()


def shelf(page):
    page.locator("#tool-interactions").click()
    tray=page.locator("#component-shelf")
    expect(tray).to_be_visible()
    buttons=tray.locator('.mc-strip button:visible:not([data-component="web"])')
    expect(buttons).to_have_count(14)
    expect(tray.locator("[data-component=variable]")).to_have_count(0)
    expect(tray.locator("[data-component=gantt]")).to_have_count(0)
    seen=set()
    for group in ["输入","日期时间","选择","导航","数值","操作","展示"]:
        tray.get_by_role("button",name=group,exact=True).click()
        titles=buttons.evaluate_all("nodes=>nodes.map(n=>n.title)")
        assert len(set(titles))==len(titles) and not set(titles)&seen
        seen.update(titles)
        if group=="输入":
            assert titles==["单行输入","多行输入","待办清单","标签输入","取色器","分格码"],titles
            tray.screenshot(path=OUT/"shelf-input.png")
    assert len(seen)==35 and "甘特窗口" not in seen,seen
    query=tray.get_by_role("searchbox")
    for word in ("共享变量","variable","甘特","gantt","没有此控件"):
        query.fill(word)
        expect(tray.locator(".mc-none")).to_be_visible()
    query.press("Escape")
    expect(tray.get_by_role("button",name="展示",exact=True)).to_have_attribute("aria-pressed","true")
    for word in ["单行输入","邮箱","下拉多选","仪表盘","待办清单","todo","爱心","评分"]:
        query.fill(word)
        expect(buttons).to_have_count(1)
    tray.screenshot(path=OUT/"shelf-rating.png")
    query.fill("rating")
    query.press("Enter")
    page.keyboard.press("Enter")
    placed=page.locator('.mc-widget.selected[data-kind="number"]')
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","rating")
    expect(placed.get_by_role("radio")).to_have_count(5)
    panel=page.locator(".mc-panel")
    expect(panel.locator(":scope > header strong")).to_have_text("评分")
    style=panel.get_by_label("样式",exact=True)
    assert style.locator("option").all_text_contents()==["星级评分","爱心评分"]
    style.select_option("hearts")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","hearts")
    expect(placed.get_by_role("radio",name="3 分")).to_be_checked()
    expect(placed.locator(".mc-label")).to_have_text("评分")
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    query.fill("分页")
    query.press("Enter")
    page.keyboard.press("Enter")
    expect(panel.locator(":scope > header strong")).to_have_text("分页")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","pagination")
    expect(placed.get_by_role("button",name="第 3 页")).to_have_attribute("aria-current","page")
    style.select_option("pager")
    expect(placed.locator(".mc-face")).to_have_attribute("data-variant","pager")
    expect(placed.locator("input")).to_have_value("3")
    expect(placed.locator("input")).to_have_attribute("max","12")
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    tray.get_by_role("button",name="选择",exact=True).click()
    tray.screenshot(path=OUT/"shelf-choice.png")
    tray.get_by_role("button",name="输入",exact=True).click()
    tray.get_by_role("button",name="单行输入",exact=True).click()
    page.keyboard.press("Enter")
    text=page.locator('.mc-widget.selected[data-kind="text"]')
    entry=text.locator("input")
    expect(entry).to_have_attribute("type","text")
    initial_width=text.bounding_box()["width"]
    mode=panel.get_by_label("输入类型",exact=True)
    style.select_option("line")
    expect(text.locator(".mc-face")).to_have_attribute("data-variant","line")
    mode.select_option("email")
    expect(entry).to_have_attribute("type","email")
    expect(entry).to_have_css("border-bottom-width","2px")
    entry.fill("qa@example.org")
    entry.press("Enter")
    expect(entry).to_have_value("qa@example.org")
    entry.press("F2")
    style.select_option("stacked")
    expect(entry).to_have_attribute("type","email")
    expect(entry).to_have_value("qa@example.org")
    expect(text.locator(".mc-face")).to_have_css("display","grid")
    panel.screenshot(path=OUT/"properties-email.png")
    mode.select_option("url")
    expect(mode).to_have_value("email")
    expect(entry).to_have_value("qa@example.org")
    expect(panel.locator("output").last).to_contain_text("已保留原内容")
    mode.select_option("default")
    expect(entry).to_have_attribute("type","text")
    expect(style).to_have_value("stacked")
    expect(text).to_have_css("width","254px")
    assert abs(text.bounding_box()["width"]-initial_width)<1
    panel.get_by_role("button",name="关闭组件属性").click()
    page.locator("#tool-interactions").click()
    query.fill("下划线")
    expect(buttons.filter(has_text="单行输入")).to_have_count(1)
    buttons.filter(has_text="单行输入").click()
    page.keyboard.press("Enter")
    expect(text.locator(".mc-face")).to_have_attribute("data-variant","line")
    panel.get_by_role("button",name="关闭组件属性").click()



def shelf_page(browser, **options):
    # The desktop editor uses the side panel. Exercise the strip in the
    # same Android layout as check-component-catalog.py.
    android=runpy.run_path(str(ROOT/"scripts/check-android-browser.py"))
    context=professional_context(browser, user_agent=android["USER_AGENT"], **options)
    context.add_init_script(android["IPC"])
    return context.new_page()


def touch_shelf(browser,html):
    for width,height in [(390,844),(860,680),(1280,720)]:
        page=shelf_page(browser, viewport={"width":width,"height":height}, has_touch=True, offline=True)
        page.set_default_timeout(5000)
        page.goto(html.as_uri())
        expect(page.locator(".mc-widget")).to_have_count(9)
        if not page.locator("#tool-interactions").is_visible():
            page.locator("#toggle-creation").tap()
        page.locator("#tool-interactions").tap()
        tray=page.locator("#component-shelf")
        tray.get_by_role("searchbox").fill("级联")
        rect=tray.bounding_box()
        assert rect["x"]>=0 and rect["x"]+rect["width"]<=width
        assert rect["y"]+rect["height"]<=page.locator("#main-tools").bounding_box()["y"]
        tray.get_by_role("button",name="层级选择").tap()
        page.touchscreen.tap(width/2,150)
        expect(page.locator(".mc-widget.selected .mc-cascader")).to_be_visible()
        page.context.close()
    print("Touch shelf placement OK at 390, 860 and 1280 CSS pixels",flush=True)


def review(browser,folder):
    board=Path(folder)/"review.mgcanvas"
    report=run(sys.executable,"-X","utf8",ROOT/"skills/mg-canvas-diagrams/examples/mgcanvas.py",
               "--repo",ROOT,"new",board,"--ops",ROOT/"skills/mg-canvas-diagrams/examples/review-controls.json","--check")
    assert report["verified"] and not report["audit"]["total"],report["audit"]
    html=board.with_suffix(".html")
    run("node","scripts/mgcanvas.mjs","preview","--file",board,"--out",html)
    page=professional_context(browser, viewport={"width":1440,"height":920}, offline=True).new_page()
    page.set_default_timeout(5000)
    errors=[]
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.goto(html.as_uri())
    expect(page.locator(".mc-widget")).to_have_count(9)
    expect(page.locator('[data-state="invalid"]')).to_have_count(0)
    page.screenshot(path=OUT/"review.png")
    phase=widget(page,"phase")
    phase.get_by_role("tab",name="开发").click()
    expect(widget(page,"milestones").get_by_role("button",name="开发")).to_have_attribute("aria-current","step")
    widget(page,"switcher").get_by_role("button",name="移入详情").click()
    expect(widget(page,"scope").get_by_role("button",name="移除详情")).to_be_visible()
    widget(page,"percent").get_by_role("slider").press("ArrowRight")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","80")
    widget(page,"stars").get_by_role("radio").last.click()
    table=page.evaluate("""async ()=> (await mgCanvasTools.callTool("canvas_read",{detail:"full",ids:["result"]})).structuredContent""")
    values=[cell["text"] for cell in table["objects"][0]["object"]["cells"][1]]
    assert values[1:5]==["开发","首页、搜索、详情","5","80"],values
    result=page.evaluate("""async revision=>(await mgCanvasTools.callTool("canvas_edit",{
      baseRevision:revision,operationId:"reverse-review",
      operations:[{op:"cell",id:"result",row:1,col:1,text:"验收"},{op:"cell",id:"result",row:1,col:4,text:"90"}]
    })).structuredContent""",table["revision"])
    assert result["ok"],result
    expect(phase.get_by_role("tab",name="验收")).to_have_attribute("aria-selected","true")
    expect(widget(page,"percent").get_by_role("slider")).to_have_value("90")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","90")
    history_action(page,"undo")
    expect(phase.get_by_role("tab",name="开发")).to_have_attribute("aria-selected","true")
    expect(widget(page,"summary").locator("progress")).to_have_attribute("value","80")
    assert not errors,errors
    page.context.close()
    touch_shelf(browser,html)
    print("Table, tabs, rating, transfer, progress, reverse WebMCP edit and single undo OK",flush=True)


def check():
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        ops=run("node","scripts/component-library.mjs")
        # Pressed state belongs to a toggle with a target. Exercise the five
        # button skins against a real switch while keeping the gallery unchanged.
        for op in ops:
            if op.get("op")=="control" and op["config"]["kind"]=="button":
                op["config"].update(target={"id":"stateoff"},field="value",command="toggle")
        project=Path(folder)/"library.mgcanvas"
        batch=project.with_suffix(".json")
        batch.write_text(json.dumps(ops,ensure_ascii=False),encoding="utf8")
        report=run(sys.executable,"-X","utf8",ROOT/"skills/mg-canvas-diagrams/examples/mgcanvas.py",
                   "--repo",ROOT,"new",project,"--ops",batch,"--check")
        assert report["verified"] and not report["audit"]["total"],report["audit"]
        offline=project.with_suffix(".html")
        run("node","scripts/mgcanvas.mjs","preview","--file",project,"--out",offline)
        browser=pw.chromium.launch(channel="chrome",headless=True)
        review(browser,folder)
        for theme in ["dark","light"]:
            errors=[]
            def gallery(strip=False):
                # A reload restores the draft, including controls placed in shelf().
                options=dict(viewport={"width":2220,"height":1670}, color_scheme=theme, offline=True)
                page=shelf_page(browser,**options) if strip else professional_context(browser,**options).new_page()
                page.set_default_timeout(5000)
                page.on("pageerror",lambda error:errors.append(str(error)))
                page.goto(offline.as_uri())
                expect(page.locator(".mc-widget")).to_have_count(81)
                expect(page.locator('[data-state="invalid"]')).to_have_count(0)
                return page
            page=gallery()
            page.screenshot(path=OUT/f"all-{theme}.png")
            for fn in [states,actions]:
                fn(page)
                print(theme,fn.__name__,"OK",flush=True)
            for exercise in (shelf, inputs, choices, indicators):
                page.context.close()
                page=gallery(exercise is shelf)
                exercise(page)
                print(theme,exercise.__name__,"OK",flush=True)
            assert not errors,errors
            page.context.close()
        browser.close()


if __name__=="__main__":
    check()
