"""Exercise calculator editing, dependency recovery and the Chrome clipboard in an isolated profile."""
from pathlib import Path
import argparse
import json

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload
from workspace_browser_controls import export_action, open_menu_group, professional_context

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "docs/fixtures/Reading-Budget.mgcanvas"


def verify(page, url, pictures):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("localStorage.setItem('mg-canvas:workspace-theme','light')")
    page.goto(url)
    field = page.locator('.card-editor[data-kind="calculator"] textarea')
    bulk = page.get_by_role("button", name="复制全部结果", exact=True)
    results = page.locator(".calc-value > span:first-of-type")

    def picture(name):
        if pictures:
            page.screenshot(path=ROOT / f"dist/qa/calculator/{name}.png", animations="disabled", caret="initial")

    def select(source):
        field.focus()
        field.evaluate("""(el, text) => {
            const i=el.value.indexOf(text);
            if(i===-1)throw Error(text);
            el.setSelectionRange(i,i+text.length);
        }""", source)

    def clipboard():
        return page.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n")

    def check_icons():
        expect(page.locator(".calc-actions > button")).to_have_count(2)
        expect(bulk).to_have_attribute("title", "复制全部结果")
        expect(bulk).to_have_text("")
        expect(bulk.locator("svg use").first).to_have_attribute("href", "#glyph-copy")
        expect(page.locator('.calc-actions > button[aria-label="更多操作"]')).to_be_visible()

    reference = page.get_by_role("dialog", name="语法与单位速查")

    def open_reference():
        actions = page.locator(".calc-actions")
        actions.get_by_role("button", name="更多操作", exact=True).click()
        actions.get_by_role("button", name="语法与单位速查", exact=True).click()
        expect(reference).to_be_visible()
        expect(reference.locator("button")).to_have_count(0)
        expect(reference.locator("h3")).to_contain_text(["常用写法", "函数", "单位"])
        expect(reference).to_contain_text("36 km/h 转 m/s")
        assert reference.evaluate("e => e.scrollWidth <= e.clientWidth")

    panel = page.locator("#mind-quick-panel")
    toggle = page.locator("#toggle-mind-properties")

    def check_no_formatting():
        expect(panel).to_be_hidden()
        expect(toggle).to_be_hidden()
        expect(page.locator("#text-format-bar")).to_be_hidden()
        expect(panel.locator("#mind-panel-fields > *")).to_have_count(0)

    def reopen(data):
        page.locator("#project-picker").set_input_files({
            "name": "周末读书会.mgcanvas", "mimeType": "application/octet-stream", "buffer": data})
        expect(page.locator("#status")).to_contain_text("项目已打开")

    reopen(FIXTURE.read_bytes())
    # The result can also be copied from the canvas without entering text edit mode.
    page.evaluate("navigator.clipboard.writeText('unchanged')")
    page.mouse.click(799, 644)
    expect(page.locator("#status")).to_contain_text("已复制")
    assert clipboard() == "76.67"
    expect(field).to_have_count(0)
    # The calculator must neither inherit the sticky's inspector nor change the user's panel preference.
    page.mouse.click(1020, 485)
    expect(panel).to_be_visible()
    expect(panel.locator(".font-picker")).to_be_visible()
    page.mouse.click(340, 226)
    check_no_formatting()
    page.mouse.click(1020, 485)
    expect(panel).to_be_visible()
    toggle.click()
    expect(panel).to_be_hidden()
    page.mouse.click(340, 226)
    check_no_formatting()
    page.mouse.click(1020, 485)
    expect(toggle).to_be_enabled()
    expect(panel).to_be_hidden()
    toggle.click()
    expect(panel).to_be_visible()

    # The header selects the card. Dragging its body must not open the editor.
    page.mouse.click(340, 226)
    expect(field).to_have_count(0)
    expect(page.locator(".calc-selection")).to_be_visible()
    check_icons()
    open_reference()
    page.mouse.click(30, 435)
    expect(reference).to_have_count(0)
    expect(field).to_have_count(0)
    check_icons()
    page.locator("#canvas").press("Alt+F10")
    check_no_formatting()
    picture("no-panel-selected")
    page.locator("#canvas").press("F2")
    expect(field).to_be_focused()
    field.press("Alt+F10")
    check_no_formatting()
    expect(field).to_be_focused()
    field.press("Escape")
    check_no_formatting()
    bulk.click()
    assert clipboard() == "餐费\t1500\n合计\t2300\n人均\t76.67"
    expect(bulk.locator(".calc-receipt use")).to_have_attribute("href", "#glyph-check")
    page.mouse.move(340, 333)
    page.mouse.down()
    page.mouse.move(398, 372, steps=8)
    page.mouse.up()
    expect(field).to_have_count(0)
    page.locator("#canvas").press("Control+z")
    page.mouse.click(925, 760)
    page.mouse.click(340, 333)
    expect(field).to_be_focused()
    check_no_formatting()
    check_icons()
    assert field.evaluate("e => e.selectionStart < e.value.indexOf('\\n')")
    expect(results).to_have_text(["1,500", "2,300", "76.67"])
    original = field.input_value()
    select("30")
    open_reference()
    picture("reference-open")
    reference.get_by_text("round(1.235, 2)", exact=True).dblclick()
    page.keyboard.press("Escape")
    expect(reference).to_have_count(0)
    expect(field).to_be_focused()
    assert field.evaluate("e => e.value.slice(e.selectionStart, e.selectionEnd)") == "30"
    open_reference()
    page.mouse.click(30, 435)
    expect(reference).to_have_count(0)
    expect(field).to_be_focused()
    expect(field).to_have_value(original)
    check_icons()
    field.press("Control+c")
    assert clipboard() == "30"
    field.press("ArrowRight")
    page.locator(".calc-value").last.hover()
    picture("budget")
    page.locator(".calc-value").last.click()
    assert clipboard() == "76.67"
    bulk.click()
    assert clipboard() == "餐费\t1500\n合计\t2300\n人均\t76.67"

    select("30")
    page.keyboard.insert_text("24")
    expect(results).to_have_text(["1,200", "2,000", "83.33"])
    expect(page.locator(".calc-ref.referenced")).to_have_count(2)
    picture("changed")
    select("场地费 = 800\n")
    page.keyboard.insert_text("\n场地费 = 800 × 折扣")
    expect(page.locator(".calc-error")).to_have_text("请先定义「折扣」")
    expect(page.locator(".calc-waiting")).to_have_text(["等待「场地费」", "等待「合计」"])
    expect(results).to_have_text(["1,200"])
    expect(bulk).to_be_disabled()
    page.locator(".calc-value").click()
    assert clipboard() == "1200"
    picture("missing")

    # Use the browser's composition events. Candidate text must not be evaluated.
    field.focus()
    field.press("Home")
    field.press("ArrowUp")
    ime = page.context.new_cdp_session(page)
    ime.send("Input.imeSetComposition", {"text": "zhekou", "selectionStart": 6, "selectionEnd": 6})
    expect(page.locator(".card-editor")).to_have_attribute("data-composing", "true")
    expect(results).to_have_text(["1,200"])
    ime.send("Input.insertText", {"text": "折扣"})
    ime.detach()
    page.keyboard.insert_text(" = 0.9")
    expect(results).to_have_text(["720", "1,200", "1,920", "80"])
    expect(page.locator(".calc-error,.calc-waiting")).to_have_count(0)
    expect(bulk).to_be_enabled()
    corrected = field.input_value()
    bulk.click()
    assert clipboard() == "场地费\t720\n餐费\t1200\n合计\t1920\n人均\t80"
    page.locator(".calc-value").last.click()
    assert clipboard() == "80"
    picture("recovered")
    field.press("Escape")
    expect(field).to_have_count(0)

    page.keyboard.press("Control+z")
    page.keyboard.press("F2")
    expect(field).to_have_value(original)
    field.press("Escape")
    page.keyboard.press("Control+y")
    page.mouse.click(332, 328)
    expect(field).to_have_value(corrected)
    page.mouse.click(925, 760)
    expect(field).to_have_count(0)
    with page.expect_download() as download:
        export_action(page, "project-export").click()
    data = download.value.path().read_bytes()
    budget = project_payload(data)["document"]["objects"]["budget"]
    assert budget["label"] == corrected and budget["content"]["title"] == "活动预算（元）"
    reopen(data)
    page.mouse.click(342, 331)
    expect(results).to_have_text(["720", "1,200", "1,920", "80"])
    page.mouse.click(925, 760)
    expect(field).to_have_count(0)

    # The popover creates a new blank scope. Its numbers cannot change the first card.
    page.locator("#table-picker").click()
    page.locator("#tool-calculator").click()
    page.mouse.click(275, 182)
    expect(field).to_be_focused()
    check_no_formatting()
    expect(field).to_have_value("")
    # The raw expression stays editable until a real newline. Formatting and the
    # line break share one undo entry and leave the caret on the new line.
    for raw, formatted in [("a=123", "a = 123"), ("b=321", "b = 321"), ("c=a*b", "c = a × b")]:
        previous = field.input_value()
        field.press_sequentially(raw)
        expect(field).to_have_value(previous + raw)
        field.press("Enter")
        expect(field).to_have_value(previous + formatted + "\n")
        assert field.evaluate("e=>e.selectionStart===e.selectionEnd && e.selectionEnd===e.value.length")
    expect(results).to_have_text(["39,483"])
    if pictures:
        page.locator(".card-editor").screenshot(path=ROOT / "dist/qa/calculator/formatted.png",
                                                animations="disabled", caret="initial")
    field.press("Control+z")
    expect(field).to_have_value("a = 123\nb = 321\nc=a*b")
    field.press("Control+y")
    expect(field).to_have_value("a = 123\nb = 321\nc = a × b\n")
    # No trailing Enter. Copying must not commit, move the caret or add a blank row.
    field.press("Control+z")
    bulk.click()
    assert clipboard() == "c\t39483"
    expect(field).to_be_focused()
    expect(field).to_have_value("a = 123\nb = 321\nc=a*b")
    box = field.bounding_box()
    page.mouse.click(40, 755)
    expect(field).to_have_count(0)
    page.mouse.click(box["x"] + 14, box["y"] + 25)
    expect(field).to_have_value("a = 123\nb = 321\nc = a × b")
    expect(results).to_have_text(["39,483"])
    field.press("Control+End")
    if pictures:
        page.locator(".card-editor").screenshot(path=ROOT / "dist/qa/calculator/last-line.png",
                                                animations="disabled", caret="initial")
    field.press("Enter")
    page.keyboard.insert_text("d=aXb")
    expect(results).to_have_text(["39,483", "39,483"])
    page.locator(".calc-value").last.click()
    assert clipboard() == "39483"
    field.press("Control+Enter")
    expect(field).to_have_count(0)
    completed = "a = 123\nb = 321\nc = a × b\nd = a × b"
    with page.expect_download() as exported:
        export_action(page, "project-export").click()
    saved = project_payload(exported.value.path().read_bytes())["document"]["objects"]
    assert any(obj.get("label") == completed for obj in saved.values())
    assert saved["budget"]["label"] == corrected
    page.locator("#canvas").press("F2")
    expect(field).to_have_value(completed)
    field.press("Control+a")
    page.evaluate("s=>navigator.clipboard.writeText(s)", "a=2\nb=3\n\n# 1/2\nc=a*b\n错=2+\n余=c/2")
    field.press("Control+v")
    field.press("Escape")
    page.locator("#canvas").press("F2")
    expect(field).to_have_value("a = 2\nb = 3\n\n# 1/2\nc = a × b\n错=2+\n余 = c ÷ 2")
    field.press("Escape")
    page.keyboard.press("Control+z")
    page.locator("#canvas").press("F2")
    expect(field).to_have_value(completed)
    field.fill("x=4\n税费=x/2# 保留 x/2\n末行=1+2")
    select("保留 x/2")
    field.press("ArrowRight")
    field.press("Enter")
    expect(field).to_have_value("x=4\n税费 = x ÷ 2  # 保留 x/2\n\n末行=1+2")
    select("1+2")
    field.press("ArrowLeft")
    field.press("Enter")
    expect(field).to_have_value("x=4\n税费 = x ÷ 2  # 保留 x/2\n\n末行=\n1+2")
    field.fill("")
    page.locator(".calc-example").click()
    expect(results).to_have_text(["1,500", "2,300", "76.67"])
    field.fill("人数 = 0\n12 / 人数\n8 + 3")
    expect(page.locator(".calc-error")).to_have_text("除数不能为零")
    expect(results).to_have_text(["11"])
    field.press("Escape")
    selected = page.locator(".calc-selection")
    selected.get_by_role("button", name="更多操作").click()
    selected.get_by_role("button", name="复制算式").click()
    expect(selected.locator(".calc-receipt")).to_have_attribute("aria-label", "已复制")
    assert clipboard() == "人数 = 0\n12 ÷ 人数\n8 + 3"
    selected.get_by_role("button", name="更多操作").click()
    selected.get_by_role("button", name="修改卡片标题").click()
    title = page.locator(".calc-title")
    expect(title).to_be_focused()
    title.fill("试算")
    title.press("Enter")
    expect(field).to_be_focused()
    field.press("Escape")
    page.locator("#canvas").press("F2")
    expect(title).to_have_value("试算")
    field.press("Escape")
    page.mouse.click(58, 152, button="right")
    submenu = open_menu_group(page, "在此添加")
    submenu.get_by_role("menuitem", name="添加计算卡片").click()
    expect(field).to_have_value("")
    check_no_formatting()
    page.keyboard.insert_text("人数 + 1")
    expect(page.locator(".calc-error")).to_have_text("请先定义「人数」")
    field.press("Enter")
    page.keyboard.insert_text("6 × 7")
    expect(results).to_have_text(["42"])
    field.press("Escape")
    # The narrowest card must show every digit, with no extra space reserved for a hidden icon.
    small = json.loads(FIXTURE.read_text("utf8"))
    card = small["objects"][0]
    card["width"] = 336
    card["label"] = "人数＝２，０００\n场地费＝８００\n餐费＝人数 × ５０\n总价 = 场地费 + 餐费\n人均 = 总价 ÷ 人数"
    reopen(json.dumps(small, ensure_ascii=False).encode())
    page.mouse.click(266, 232)
    check_icons()
    button = bulk.bounding_box()
    selected.get_by_role("button", name="更多操作").click()
    selected.get_by_role("button", name="修改卡片标题").click()
    title.fill("共读会预算")
    title.press("Escape")
    page.mouse.click(266, 330)
    expect(field).to_have_value(card["label"])  # Renaming alone must not rewrite old expressions.
    check_icons()
    assert abs(bulk.bounding_box()["x"] - button["x"]) < 1
    expect(results).to_have_text(["100,000", "100,800", "50.4"])
    assert results.evaluate_all("labels => labels.every(l => l.clientWidth >= l.scrollWidth)")
    picture("narrow")
    page.locator(".calc-value").nth(1).click()
    assert clipboard() == "100800"
    field.fill("人数＝２４\n每人餐费＝５０\n场地费＝８００\n折扣＝９０％\n合计＝人数×每人餐费＋场地费×折扣\n人均＝合计／人数")
    expect(results).to_have_text(["0.9", "1,920", "80"])
    bulk.click()
    assert clipboard() == "折扣\t0.9\n合计\t1920\n人均\t80"
    field.fill("光速\n180° 转 rad\n1.23456e-8 m/s\n2026-12-25+7天")
    assert results.evaluate_all("labels => labels.every(l => !l.innerText.includes('NaN') && l.clientWidth >= l.scrollWidth)")
    page.locator(".calc-value").first.click()
    assert clipboard() == "299792458 m/s"
    picture("small-units")
    field.press("Escape")

    # The editor, static canvas and a reopened project must all use the same quantities.
    reopen(FIXTURE.read_bytes())
    page.mouse.click(339, 330)
    title.fill("读书会 · 茶水采购")
    field.fill("# 每人一杯\n人数=30\n每杯=250mL\n茶水=人数*每杯\n每瓶=1.5L\n瓶数=ceil(茶水/每瓶)\n费用=瓶数*6")
    expect(results).to_have_text(["7.5 L", "5", "30"])
    select("30")
    page.keyboard.insert_text("31")
    expect(results).to_have_text(["7.75 L", "6", "36"])
    select("人数*每杯")
    page.keyboard.insert_text("人数*每杯+1g")
    expect(page.locator(".calc-error")).to_have_text("体积和质量不能相加")
    expect(page.locator(".calc-waiting")).to_have_text(["等待「茶水」", "等待「瓶数」"])
    expect(bulk).to_be_disabled()
    select("+1g")
    field.press("Backspace")
    expect(bulk).to_be_enabled()
    page.mouse.click(925, 760)
    expect(field).to_have_count(0)
    page.mouse.click(339, 330)
    expect(results).to_have_text(["7.75 L", "6", "36"])
    expect(field).to_have_value("# 每人一杯\n人数 = 31\n每杯 = 250 mL\n茶水 = 人数 × 每杯\n每瓶 = 1.5 L\n瓶数 = ceil(茶水 ÷ 每瓶)\n费用 = 瓶数 × 6")
    picture("tea")
    bulk.click()
    assert clipboard() == "茶水\t7.75 L\n瓶数\t6\n费用\t36"
    title.fill("读书会 · 科学小实验")
    field.fill("# 运动与力\n质量=10kg\n加速度=9.8m/s^2\n力=质量*加速度\n# 数学\npi*5**2\nsqrt(16)\n2.99e8")
    field.press("Escape")
    page.locator("#canvas").press("F2")
    scientific = "# 运动与力\n质量 = 10 kg\n加速度 = 9.8 m/s²\n力 = 质量 × 加速度\n# 数学\nπ × 5²\n√16\n2.99 × 10⁸"
    expect(field).to_have_value(scientific)
    expect(results).to_have_text(["98 N", "78.539816", "4", "2.99 × 10⁸"])
    field.press("Control+End")
    picture("science")
    page.locator(".calc-value").last.click()
    assert clipboard() == "299000000"
    field.press("Escape")
    with page.expect_download() as science_export:
        export_action(page, "project-export").click()
    reopen(science_export.value.path().read_bytes())
    page.mouse.click(340, 333)
    expect(field).to_have_value(scientific)
    expect(results).to_have_text(["98 N", "78.539816", "4", "2.99 × 10⁸"])
    field.fill("路程=12km\n时间=30 min\n速度=路程/时间\n速度 转 m/s")
    expect(results).to_have_text(["24 km/h", "6.666667 m/s"])
    select("min")
    page.keyboard.insert_text("s")
    expect(results).to_have_text(["1,440 km/h", "400 m/s"])
    title.fill("读书会 · 骑行与物资")
    field.fill("# 日程\n里程=36km\n时长=1小时30分钟")
    field.press("Control+End")
    field.press("Enter")
    expect(field).to_have_value("# 日程\n里程=36km\n时长 = 1 小时 30 分钟\n")
    page.keyboard.insert_text("速度=里程/时长\n秒速=round(速度转m/s,8)\n# 书签盒\n体积=3cmX4cmx2cm")
    quantities = ["1.5 h", "24 km/h", "6.66666667 m/s", "24 cm³"]
    expect(results).to_have_text(quantities)
    select("30 分钟")
    page.keyboard.insert_text("15分钟")
    expect(results).to_have_text(["1.25 h", "28.8 km/h", "8 m/s", "24 cm³"])
    select("15分钟")
    page.keyboard.insert_text("30千克")
    expect(bulk).to_be_disabled()
    expect(results).to_have_text(["24 cm³"])
    page.locator(".calc-waiting").last.click()
    assert field.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == "千克"
    page.keyboard.insert_text("分钟")
    expect(results).to_have_text(quantities)
    page.mouse.click(925, 760)
    page.mouse.click(340, 333)
    expect(field).to_have_value("# 日程\n里程 = 36 km\n时长 = 1 小时 30 分钟\n速度 = 里程 ÷ 时长\n"
                                "秒速 = round(速度 转 m/s, 8)\n# 书签盒\n体积 = 3 cm × 4 cm × 2 cm")
    expect(results).to_have_text(quantities)
    picture("mixed-units")
    page.locator(".calc-value").nth(2).click()
    assert clipboard() == "6.66666667 m/s"
    bulk.click()
    assert clipboard() == "时长\t1.5 h\n速度\t24 km/h\n秒速\t6.66666667 m/s\n体积\t24 cm³"
    field.fill("0.1+0.2-0.3\nmod(0.3,0.1)\n1e-16")
    expect(results).to_have_text(["0", "0", "1 × 10⁻¹⁶"])
    field.fill("sin(30°)\nlog(8,2)\nmedian(2,4,9)\n0xFF\n2026-12-25 + 7天")
    expect(results).to_have_text(["0.5", "3", "4", "255", "2027-01-01"])
    field.fill("原价=200\n原价打85折\n原价涨10%\n17:30-14:00")
    expect(results).to_have_count(0)
    expect(page.locator(".calc-error")).to_have_count(3)
    field.fill("x=4\n2x+3")
    field.press("Control+End")
    field.press("Enter")
    expect(field).to_have_value("x=4\n2 × x + 3\n")
    page.keyboard.insert_text("2x3\n2(3+4)\n=SUM(1,2,3)\n17 mod 5\n3‰*1000\nhypot(3cm,40mm)")
    expect(results).to_have_text(["11", "6", "14", "6", "2", "3", "5 cm"])
    title.fill("今日消费")
    expenses = "火锅 = 200 元\nktv = 3000\n洗脚 = 2000\n今日消费 = 火锅 + ktv + 洗脚"
    field.fill(expenses)
    expect(results).to_have_text(["5,200 元"])
    bulk.click()
    assert clipboard() == "今日消费\t5200 元"
    picture("expenses")
    field.fill(expenses.replace("200 元", "200 元²").replace("3000", "3000 元").replace("2000", "2000²"))
    error = page.locator(".calc-error")
    invalid = page.locator(".calc-invalid")
    expect(results).to_have_text(["4,000,000"])
    expect(error).to_have_text("元与元²不能相加")
    expect(invalid).to_have_text(["火锅", "ktv"])
    assert all(name in error.get_attribute("title") for name in ("火锅", "ktv"))
    picture("unit-power")
    select("200 元²")
    page.keyboard.insert_text("200² 元")
    expect(results).to_have_text(["40,000 元", "4,000,000", "4,043,000 元"])
    field.fill("总计 = 甲 + 乙 + 丙\n人均 = 总计 / 3\n5+7")
    expect(invalid).to_have_text(["甲", "乙", "丙"])
    expect(error).to_have_text("3 处未定义")
    expect(results).to_have_text(["12"])
    expect(bulk).to_be_disabled()
    picture("multiple-issues")
    for name in ("甲", "乙", "丙", "甲"):
        error.click()
        expect(field).to_be_focused()
        assert field.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == name
    page.keyboard.insert_text("20元")
    expect(invalid).to_have_text(["乙", "丙"])
    expect(error).to_have_text("2 处未定义")
    field.fill("总计 = 20元 + 30 + 40\n人均 = 总计 / 3\n5+7")
    expect(page.locator(".calc-error,.calc-waiting,.calc-invalid")).to_have_count(0)
    expect(results).to_have_text(["90 元", "30 元", "12"])
    expect(bulk).to_be_enabled()
    title.fill("读书会 · 活动预算")
    field.fill("# 周末读书会\n人数=30\n餐费=人数*￥50\n场地费=800元\n合计=餐费+场地费\n人均=Ans/人数=")
    expect(results).to_have_text(["1,500 元", "2,300 元", "76.67 元"])
    select("30")
    page.keyboard.insert_text("24")
    expect(results).to_have_text(["1,200 元", "2,000 元", "83.33 元"])
    select("场地费=800元")
    page.keyboard.insert_text("场地费=800元*系数")
    expect(bulk).to_be_disabled()
    page.locator(".calc-waiting").last.click()
    assert field.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == "系数"
    page.keyboard.insert_text("90%")
    expect(results).to_have_text(["1,200 元", "720 元", "1,920 元", "80 元"])
    select("24")
    page.keyboard.insert_text("30")
    select("*90%")
    field.press("Backspace")
    page.mouse.click(925, 760)
    with page.expect_download() as daily_export:
        export_action(page, "project-export").click()
    data = daily_export.value.path().read_bytes()
    if pictures:
        (ROOT / "dist/qa/calculator/daily.mgcanvas").write_bytes(data)
    reopen(data)
    page.mouse.click(339, 330)
    expect(field).to_have_value("# 周末读书会\n人数 = 30\n餐费 = 人数 × ¥50\n场地费 = 800 元\n合计 = 餐费 + 场地费\n人均 = Ans ÷ 人数")
    expect(results).to_have_text(["1,500 元", "2,300 元", "76.67 元"])
    picture("daily")
    page.locator(".calc-value").last.click()
    assert clipboard() == "76.67 元"
    bulk.click()
    assert clipboard() == "餐费\t1500 元\n合计\t2300 元\n人均\t76.67 元"
    field.press("Escape")

    reopen(FIXTURE.read_bytes())
    page.mouse.dblclick(339, 330)
    # Follow a dependency beyond the scrollport, then replace only the fault.
    unrelated = "\n".join(f"v{i} = {i} + 1" for i in range(350))
    field.fill("人数 = 24\n餐费 = 学生人数 × 50\n" + unrelated + "\n合计 = 餐费 + 800\n人均 = 合计 ÷ 人数")
    expect(page.locator(".calc-waiting")).to_have_count(2)
    middle = page.locator(".calc-row").nth(150).element_handle()
    field.press("Control+End")
    page.locator(".calc-waiting").last.click()
    expect(field).to_be_focused()
    assert field.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)") == "学生人数"
    assert field.evaluate("e=>e.scrollTop") < 100
    expect(page.locator(".calc-invalid")).to_be_in_viewport()
    page.keyboard.insert_text("人数")
    expect(page.locator(".calc-waiting,.calc-error")).to_have_count(0)
    expect(results.last).to_have_text("83.33")
    assert middle.evaluate("e=>e.isConnected"), "replaced an unrelated row"
    edited = page.locator(".calc-row").first.element_handle()
    dependent = page.locator(".calc-value").last.element_handle()
    select("24")
    page.keyboard.insert_text("30")
    expect(results.last).to_have_text("76.67")
    assert middle.evaluate("e=>e.isConnected")
    assert edited.evaluate("e=>e.isConnected && e.textContent.includes('30')")
    assert dependent.evaluate("b=>b.isConnected && b.title==='76.67' && b.value==='76.67'")
    field.press("Control+End")
    page.locator(".calc-value").last.click()
    assert clipboard() == "76.67"
    field.press("Escape")
    assert not errors, errors
    print("Verified implicit products, spreadsheet formulas, Ans, amounts, reopening and excluded sentence and clock syntax.")
    print("Verified scientific notation, mixed units, decimal precision, tea procurement, correction, dates, trig, stats, clipboard and reopened formulas.")
    print("Verified calculator selection and editing skip the inspector and format bar without changing sticky panel preferences.")
    print("Verified the syntax and units reference on selected and edited cards, including dismissal and text selection.")
    print("Verified mixed yuan totals, powers on units and numbers, multiple error locations and recovery.")
    print("Verified direct editing, drag, compact copy controls and last-line formatting on click-away, Ctrl+Enter and Esc.")
    print("Verified grouped and full-width input, percentages, narrow values, offscreen errors and row reuse.")
    print("Verified 2300 / 76.67, 2000 / 83.33, missing discount, 1920 / 80, IME, clipboard, undo/redo and reopen.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=(ROOT / "dist/Canvas-M5BE-Preview.html").as_uri())
    parser.add_argument("--pictures", action="store_true")
    args = parser.parse_args()
    with sync_playwright() as pw:
        with pw.chromium.launch(channel="chrome", headless=True) as browser:
            with professional_context(browser, viewport={"width": 1440, "height": 900},
                                      permissions=["clipboard-read", "clipboard-write"], accept_downloads=True) as context:
                page = context.new_page()
                page.set_default_timeout(6000)
                verify(page, args.url, args.pictures)
