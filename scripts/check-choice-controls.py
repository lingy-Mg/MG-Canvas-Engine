"""Run against an offline component-library preview, or import exercise(page)."""
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright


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
    normal,segmented,dropdown,transfer=[page.locator(f'.mc-widget[data-id="{key}"]') for key in ids]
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


def exercise(page):
    def widget(key):
        return page.locator(f'.mc-widget[data-id="{key}"]')

    def popup(key):
        return widget(key).get_by_role("listbox")

    combo=widget("combobox").get_by_role("combobox")
    expect(combo).to_have_value("设计")
    combo.click()
    expect(popup("combobox")).to_be_visible()
    # The list must be in the top layer and anchored in screen pixels after zoom.
    anchor=widget("combobox").locator(".mc-picker").bounding_box()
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
    widget("combobox").get_by_role("button",name="清空选择").click()
    expect(combo).to_have_value("")
    widget("combobox").get_by_role("button",name="展开选项").click()
    popup("combobox").get_by_role("option",name="设计").click()
    expect(combo).to_have_value("设计")
    listing=widget("listbox").get_by_role("listbox")
    listing.select_option(label="计划")
    expect(listing).to_have_value("计划")
    tabs=widget("tabs")
    tabs.get_by_role("tab",name="设计").press("ArrowRight")
    expect(tabs.get_by_role("tab",name="开发")).to_have_attribute("aria-selected","true")
    tabs.get_by_role("tab",name="开发").press("End")
    expect(tabs.get_by_role("tab",name="验收")).to_have_attribute("aria-selected","true")
    for key,current in [("steps","step"),("breadcrumb","page")]:
        group=widget(key)
        first=group.get_by_role("button",name="计划")
        first.click()
        expect(first).to_have_attribute("aria-current",current)
        first.press("ArrowRight")
        page.keyboard.press("Enter")
        expect(group.get_by_role("button",name="设计")).to_have_attribute("aria-current",current)
    picker=widget("dropdown")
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
    transfer=widget("transfer")
    transfer.get_by_role("button",name="移入计划").click()
    expect(transfer.get_by_role("button",name="移出计划")).to_be_visible()
    transfer.get_by_role("button",name="移出计划").press("Enter")
    expect(transfer.get_by_role("button",name="移入计划")).to_be_visible()
    radio=widget("radiosegmented")
    radio.get_by_label("计划").check()
    expect(radio.locator("input:checked")).to_have_count(1)
    radio.get_by_label("计划").press("ArrowRight")
    expect(radio.get_by_label("设计")).to_be_checked()
    multi=widget("multisegmented")
    multi.get_by_label("计划").check()
    expect(multi.locator("input:checked")).to_have_count(3)
    multi.get_by_label("验收").press("Space")
    expect(multi.locator("input:checked")).to_have_count(4)
    tree=widget("tree")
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
    levels=widget("cascader").locator("select")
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


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True)
        page=browser.new_page(viewport={"width":2200,"height":1580})
        page.context.set_offline(True)
        errors=[]
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(Path(sys.argv[1]).resolve().as_uri())
        exercise(page)
        assert not errors, errors
        browser.close()
        print("Verified search, removable selections, transfer, keyboard navigation and segments")
