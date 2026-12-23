"""Exercise the mind-map layout chooser and native export frontend in headless Chrome."""
import argparse
from io import BytesIO
from runpy import run_path
from pathlib import Path
import struct
import xml.etree.ElementTree as ET
import zipfile

from project_test_utils import project_payload
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LAYOUTS = (
    ("tree", "项目计划", "ArrowDown", "实施步骤"),
    ("logic", "实施步骤", "ArrowRight", "编写草案"),
    ("org", "实施步骤", "ArrowDown", "编写草案"),
    ("bracket", "实施步骤", "ArrowRight", "编写草案"),
    ("tree-table", "项目计划", "ArrowDown", "实施步骤"),
    ("grid", "实施步骤", "ArrowDown", "编写草案"),
    ("fishbone", "实施步骤", "ArrowLeft", "编写草案"),
    ("timeline", "项目计划", "ArrowRight", "实施步骤"),
    ("matrix", "方案 A", "ArrowDown", "成本"),
)
helpers = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))
SVG = {"svg": "http://www.w3.org/2000/svg"}


def branch_strokes(svg):
    strokes = set()
    for element in svg.find("svg:g", SVG):
        if element.tag == f"{{{SVG['svg']}}}rect":
            break
        if "stroke" in element.attrib:
            strokes.add(element.attrib["stroke"])
    return strokes


def project_fixture(matrix=False):
    topics = {}
    for key, title, children in (
        ("root", "项目计划", ["steps", "review", "archive"]),
        ("steps", "实施步骤", ["draft", "release"]),
        ("draft", "编写草案", ["detail"]),
        ("detail", "细化检查", []),
        ("release", "内部发布", []),
        ("review", "项目评审", ["hidden"]),
        ("hidden", "隐藏条目", []),
        ("archive", "归档记录", ["summary", "space"]),
        ("summary", "整理项目发布的完整记录", []),
        ("space", "释放空间", []),
    ):
        topics[key] = {"id": key, "text": title, "childIds": children, "collapsed": key == "review"}
    if matrix:
        for key, title in {"steps": "方案 A", "archive": "方案 B", "draft": "成本",
                           "release": "交付", "summary": "交付", "space": "成本"}.items():
            topics[key]["text"] = title
    mind = {"id": "map", "kind": "mindmap", "layout": "right", "rootId": "root",
            "origin": {"x": 0, "y": 0}, "topics": topics}
    wire = {"id": "wire", "kind": "connector", "from": {"kind": "anchor", "objectId": "map",
            "topicId": "detail", "portId": "east"}, "to": {"kind": "free", "point": {"x": 515, "y": 185}},
            "routing": "straight", "waypoints": [], "label": "", "arrow": "end", "stroke": "#357fb3"}
    topics["detail"]["completed"] = True
    return {"format": "mg-canvas.project", "version": 1, "assets": {},
            "document": {"schemaVersion": 1, "id": "layout-check", "theme": "paper", "assets": {},
                         "order": ["wire", "map"], "objects": {"map": mind, "wire": wire}}}


def mind(project):
    return project["document"]["objects"]["map"]


def topic_values(project, field):
    return {key: topic[field] for key, topic in mind(project)["topics"].items() if field in topic}


def verify(browser, assets, shots):
    with helpers["desktop_context"](browser, assets) as context:
        errors = []
        context.on("weberror", lambda error: errors.append(str(error.error)))
        board = helpers["desktop_page"](context)
        page, canvas, select = board.p, board.canvas, board.label
        page.set_default_timeout(4500)

        def menu(action):
            page.evaluate("action => window.dispatchEvent(new CustomEvent('mgcanvas-menu', {detail: action}))", action)
            board.frame()

        def load(data):
            page.evaluate("window.paintedLabels = {}")
            board.open(data)

        def export(kind):
            page.evaluate("testFiles.exports.length = 0")
            menu("project-export" if kind == "mgcanvas" else "mind-export-" + kind)
            page.wait_for_function("kind => testFiles.exports[0]?.format === kind", arg=kind)
            return bytes(page.evaluate("testFiles.exports[0].bytes"))

        def snapshot():
            return project_payload(export("mgcanvas"))

        panel = page.locator("#mind-quick-panel")

        def map_fields():
            parent = panel.locator("#property-parent")
            if parent.is_visible():
                parent.click()
            return panel

        def choose_layout(layout):
            select("项目计划")
            if not panel.is_visible():
                page.locator("#toggle-mind-properties").click()
            choice = map_fields().locator(f'input[name="mindLayout"][value="{layout}"]')
            choice.check()
            expect(choice).to_be_checked()
            canvas.focus()
            menu("fit")

        prior = {}
        monochrome_strokes = set()
        for layout, start, key, target in LAYOUTS:
            project = project_fixture(layout == "matrix")
            load(project)
            choose_layout(layout)
            expect(panel).to_be_visible()
            expect(page.locator("#text-format-bar")).to_be_hidden()
            saved = snapshot()
            mind(project)["layout"] = layout
            assert saved["document"] == project["document"]
            menu("undo")
            assert mind(snapshot())["layout"] == "right"
            menu("redo")
            assert snapshot() == saved
            load(saved)
            exported = ET.fromstring(export("svg"))
            if layout == "bracket":
                braces = exported.findall(".//svg:path", SVG)
                assert len(braces) == 4 and all(brace.attrib["d"].count(" C ") == 4 for brace in braces)
            else:
                assert exported.find(".//svg:polyline", SVG) is not None
            if layout in {"tree", "org", "bracket", "fishbone", "timeline"}:
                strokes = branch_strokes(exported)
                assert len(strokes) == 1, (layout, strokes)
                monochrome_strokes.update(strokes)
            labels = ["".join(label.itertext()) for label in exported.findall(".//svg:text", SVG)]
            assert "隐藏条目" not in labels and "细化检查" in labels
            if layout == "matrix":
                assert labels.count("成本") == 3 and labels.count("交付") == 3, labels
            prior[layout] = exported.attrib["viewBox"]
            pdf = export("pdf")
            assert pdf.startswith(b"%PDF-") and b"/Subtype /Image" in pdf
            with zipfile.ZipFile(BytesIO(export("pptx"))) as deck:
                image = next(name for name in deck.namelist() if name.startswith("ppt/media/") and name.endswith(".png"))
                png = deck.read(image)
            _, _, width, height = map(float, prior[layout].split())
            scale = min(3, 4096 / max(width, height), (8_000_000 / (width * height)) ** .5)
            png_width, png_height = struct.unpack(">II", png[16:24])
            assert 0 <= png_width - width * scale < 1.001 and 0 <= png_height - height * scale < 1.001
            if shots:
                shots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=shots / f"{layout}.png")

            select(start)
            canvas.press(key)
            canvas.press("F2")
            field = page.locator(".node-editor textarea")
            expect(field).to_have_value(target)
            field.fill("已更新主题")
            field.press("Enter")
            edited = snapshot()
            edited_id = next(t["id"] for t in mind(edited)["topics"].values() if t["text"] == "已更新主题")
            assert mind(edited)["layout"] == layout
            assert edited["document"]["objects"]["wire"] == project["document"]["objects"]["wire"]
            workbench = page.locator("#mind-workbench")
            workbench.get_by_role("button", name="大纲", exact=True).click()
            row = workbench.locator(f'[data-outline-topic="{edited_id}"]')
            expect(row).to_contain_text("已更新主题")
            expect(row).to_have_attribute("aria-selected", "true")
            expect(workbench.locator('[data-outline-topic="hidden"]')).to_have_count(0)
            workbench.get_by_role("button", name="脑图", exact=True).click()
        assert len(set(prior.values())) == len(prior), prior
        assert len(monochrome_strokes) == 1, monochrome_strokes

        load(project_fixture())
        choose_layout("timeline")
        for label, date in (("实施步骤", "2026-06-20"), ("项目评审", "2026-06-01")):
            select(label)
            date_field = panel.locator('[name="topicDate"]')
            date_field.fill(date)
            expect(date_field).to_have_value(date)
            menu("fit")
        dated = snapshot()
        assert topic_values(dated, "date") == {"steps": "2026-06-20", "review": "2026-06-01"}
        assert mind(dated)["topics"]["root"]["childIds"] == ["steps", "review", "archive"]
        timeline_svg = ET.fromstring(export("svg"))
        assert branch_strokes(timeline_svg) == monochrome_strokes
        dates = ["".join(label.itertext()) for label in timeline_svg.findall(".//svg:text", SVG)]
        assert "2026-06-01" in dates and "2026-06-08" in dates and "未排期" in dates, dates
        load(dated)
        select("项目评审")
        assert page.evaluate("paintedLabels['项目评审'][0] < paintedLabels['实施步骤'][0]")
        date_field = panel.locator('[name="topicDate"]')
        expect(date_field).to_have_value("2026-06-01")
        if shots:
            page.screenshot(path=shots / "calendar-timeline.png")
        date_field.fill("2026-06-23")
        menu("fit")
        page.wait_for_function("() => paintedLabels['项目评审'][0] > paintedLabels['实施步骤'][0]")
        date_field.press("Control+z")
        expect(date_field).to_have_value("2026-06-01")
        panel.get_by_role("button", name="清除日期").click()
        assert topic_values(snapshot(), "date") == {"steps": "2026-06-20"}
        select("项目计划")
        fields = map_fields()
        fields.locator('[name="timelineFlow"][value="vertical"]').check()
        menu("fit")
        assert mind(snapshot())["structureOptions"] == {"timelineFlow": "vertical"}
        vertical_svg = ET.fromstring(export("svg"))
        assert vertical_svg.attrib["viewBox"] != timeline_svg.attrib["viewBox"]

        load(dated)
        # The date printed inside a topic opens its date editor even when the topic is focused.
        select("项目评审")
        select("2026-06-01")
        date_editor = page.get_by_role("dialog", name="编辑日期")
        date = date_editor.get_by_label("日期", exact=True)
        expect(date).to_be_focused()
        expect(date).to_have_value("2026-06-01")
        date.fill("2026-02-29")
        date.press("Enter")
        expect(date_editor.get_by_role("status")).to_contain_text("有效日期")
        date_editor.get_by_role("button", name="取消").click()
        expect(date_editor).to_be_hidden()
        assert snapshot() == dated

        select("2026-06-08")
        new_point = page.get_by_role("dialog", name="新增时间点")
        expect(new_point.get_by_label("日期", exact=True)).to_have_value("2026-06-08")
        new_point.get_by_role("button", name="取消").click()
        expect(new_point).to_be_hidden()

        # Click an unlabeled day between ticks and then enter a date outside the displayed range.
        menu("fit")
        board.frame()
        page.wait_for_function("() => paintedLabels['2026-06-08'] && paintedLabels['2026-06-15']")
        x, y = page.evaluate("""() => [paintedLabels['2026-06-08'][0] * 4/7 + paintedLabels['2026-06-15'][0] * 3/7,
                                   paintedLabels['项目计划'][1]]""")
        page.mouse.move(x, y)
        expect(canvas).to_have_css("cursor", "crosshair")
        page.mouse.click(x, y)
        expect(new_point.get_by_label("日期", exact=True)).to_have_value("2026-06-11")
        new_point.get_by_label("日期", exact=True).fill("2028-02-29")
        new_point.get_by_label("主题", exact=True).fill("后续验收")
        if shots:
            page.screenshot(path=shots / "timeline-add-date.png")
        new_point.get_by_role("button", name="确定").click()
        expect(new_point).to_be_hidden()
        added = snapshot()
        added_topics = mind(added)["topics"]
        added_id = added_topics["root"]["childIds"][-1]
        assert added_topics[added_id]["text"] == "后续验收"
        assert topic_values(added, "date")[added_id] == "2028-02-29"
        menu("undo")
        assert snapshot() == dated
        menu("redo")
        assert snapshot() == added

        load(added)
        select("项目计划")
        fields = map_fields()
        fields.locator('[name="timelineFlow"][value="vertical"]').check()
        menu("fit")
        # Editing a card date also works after switching the axis to vertical.
        select("后续验收")
        select("2028-02-29")
        expect(date).to_have_value("2028-02-29")
        date.fill("2026-06-16")
        date.press("Enter")
        expect(date_editor).to_be_hidden()
        assert topic_values(snapshot(), "date")[added_id] == "2026-06-16"
        select("2026-06-16")
        date_editor.get_by_role("button", name="清除日期").click()
        assert added_id not in topic_values(snapshot(), "date")
        page.get_by_role("button", name="新增时间点", exact=True).press("Enter")
        expect(new_point.get_by_label("日期", exact=True)).to_have_value("")
        new_point.get_by_role("button", name="取消").click()

        load(project_fixture())
        choose_layout("grid")
        columns = panel.locator('[name="gridColumns"]')
        expect(columns).to_have_value("")
        columns.select_option("2")
        expect(columns).to_have_value("2")
        menu("fit")
        page.wait_for_function("""() => ['项目评审', '归档记录']
            .every(text => document.elementFromPoint(...(paintedLabels[text] ?? [-1, -1]))?.id === 'canvas')""")
        start, end = page.evaluate("['项目评审', '归档记录'].map(text => paintedLabels[text])")
        assert start[1] < end[1]
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=10)
        page.mouse.up()
        grid_topics = mind(snapshot())["topics"]
        assert grid_topics["root"]["childIds"] == ["steps", "archive", "review"]
        assert grid_topics["archive"]["childIds"] == ["summary", "space"]
        menu("undo")
        assert mind(snapshot())["topics"]["root"]["childIds"] == ["steps", "review", "archive"]

        select("项目计划")
        fields = map_fields()
        columns.select_option("1")
        fields.locator('[name="gridAlignment"][value="left"]').check()
        grid = snapshot()
        assert mind(grid)["structureOptions"] == {"gridColumns":1,"gridAlignment":"left"}
        load(grid)
        select("项目计划")
        map_fields()
        expect(columns).to_have_value("1")

        load(project_fixture())
        choose_layout("tree-table")
        options = map_fields()
        options.get_by_role("button", name="新增数据列").click()
        options.get_by_label("第 1 列名称").fill("负责人")
        value = panel.get_by_label("负责人")
        for topic, owner in (("实施步骤", "王明"), ("内部发布", "李欣")):
            select(topic)
            value.fill(owner)
            value.press("Tab")
        table_data = topic_values(snapshot(), "structureData")
        column_id = table_data["root"]["columns"][0]["id"]
        assert table_data["steps"]["cells"] == {column_id: "王明"}
        assert table_data["release"]["cells"] == {column_id: "李欣"}
        menu("fit")
        # A leaf has no branch tab, so the cell editor is in the topic panel.
        page.wait_for_function("() => document.elementFromPoint(...(paintedLabels['李欣'] ?? [-1,-1]))?.id === 'canvas'")
        page.mouse.dblclick(*page.evaluate("paintedLabels['李欣']"))
        expect(value).to_be_focused()
        svg = export("svg").decode()
        assert "王明" in svg and "李欣" in svg

        load(project_fixture(matrix=True))
        choose_layout("matrix")
        map_fields()
        panel.get_by_role("button", name="新增矩阵行").click()
        panel.get_by_role("button", name="新增矩阵列").click()
        panel.get_by_label("行标题").fill("预算基准")
        panel.get_by_label("行标题").press("Tab")
        matrix_project = snapshot()
        assert topic_values(matrix_project, "structureData")["root"]["rows"][0]["title"] == "预算基准"
        assert "预算基准" in export("svg").decode()
        load(matrix_project)
        select("项目计划")
        expect(map_fields().get_by_label("行标题")).to_have_value("预算基准")

        load(project_fixture())
        choose_layout("matrix")
        before_matrix = snapshot()
        compact = ET.fromstring(export("svg"))
        captions = ["".join(label.itertext()) for label in compact.findall(".//svg:text", SVG)]
        assert captions.count("编写草案") == 1 and "第 2 行" in captions and "第 3 行" not in captions

        def click_blank_cell():
            board.frame()
            page.wait_for_function("""() => paintedLabels['项目评审'] && paintedLabels['第 2 行'] &&
                document.elementFromPoint(paintedLabels['项目评审'][0],paintedLabels['第 2 行'][1])?.id === 'canvas'""")
            page.mouse.click(*page.evaluate("() => [paintedLabels['项目评审'][0],paintedLabels['第 2 行'][1]]"))

        click_blank_cell()
        cell = page.locator(".node-editor textarea")
        expect(cell).to_have_value("")
        cell.press("Escape")
        expect(cell).to_be_hidden()
        assert snapshot() == before_matrix
        menu("fit")
        click_blank_cell()
        expect(cell).to_be_focused()
        cell.fill("复验通过")
        cell.press("Escape")
        expect(cell).to_be_hidden()
        edited_matrix = snapshot()
        topics = mind(edited_matrix)["topics"]
        cell_id = topics["review"]["childIds"][-1]
        row_id = topic_values(edited_matrix, "structureData")["root"]["rows"][1]["id"]
        assert topics[cell_id]["text"] == "复验通过"
        assert topic_values(edited_matrix, "structureData")[cell_id]["rowId"] == row_id
        menu("undo")
        assert snapshot() == before_matrix
        menu("redo")
        assert snapshot() == edited_matrix

        load(edited_matrix)
        select("第 2 行")
        heading = page.locator(".table-cell-editor textarea")
        expect(heading).to_have_value("第 2 行")
        heading.fill("现场校验")
        heading.press("Escape")
        expect(heading).to_be_hidden()
        retitled = snapshot()
        assert topic_values(retitled, "structureData")["root"]["rows"][1] == {"id": row_id, "title": "现场校验"}
        assert mind(retitled)["topics"][cell_id]["text"] == "复验通过"
        load(retitled)
        select("现场校验")
        expect(heading).to_have_value("现场校验")
        heading.press("Escape")
        if shots:
            page.screenshot(path=shots / "matrix-direct-edit.png")
        assert "复验通过" in export("svg").decode()

        load(project_fixture())
        choose_layout("logic")
        select("实施步骤")
        panel.get_by_role("button", name="整个分支").click()
        panel.get_by_label("子分支结构").select_option("timeline")
        panel.locator('[name="branch-timelineFlow"][value="vertical"]').check()
        menu("fit")
        select("编写草案")
        panel.locator('[name="topicDate"]').fill("2026-11-10")
        canvas.focus()
        mixed = snapshot()
        assert mind(mixed)["layout"] == "logic"
        assert topic_values(mixed, "branchStructure") == {"steps":{"layout":"timeline","options":{"timelineFlow":"vertical"}}}
        assert topic_values(mixed, "date") == {"draft":"2026-11-10"}
        assert "2026-11-10" in export("svg").decode()
        load(mixed)
        select("实施步骤")
        panel.get_by_role("button", name="整个分支").click()
        expect(panel.get_by_label("子分支结构")).to_have_value("timeline")
        expect(panel.locator('[name="branch-timelineFlow"][value="vertical"]')).to_be_checked()
        if shots:
            page.screenshot(path=shots / "mixed-diagram.png")
        panel.get_by_label("子分支结构").select_option("")
        assert not topic_values(snapshot(), "branchStructure")
        canvas.focus()
        menu("undo")
        expect(panel.get_by_label("子分支结构")).to_have_value("timeline")

        load(project_fixture())
        select("项目计划")
        field = page.locator(".node-editor textarea")
        panel.get_by_role("button", name="新增子主题", exact=True).click()
        expect(field).to_be_focused()
        field.fill("面板添加的子主题")
        field.press("Enter")
        panel.get_by_role("button", name="新增同级主题", exact=True).click()
        expect(field).to_be_focused()
        field.fill("面板添加的同级主题")
        field.press("Enter")
        topics = mind(snapshot())["topics"]
        assert [topics[key]["text"] for key in topics["root"]["childIds"][-2:]] == ["面板添加的子主题", "面板添加的同级主题"]

        load(project_fixture())
        choose_layout("fishbone")
        fields = map_fields()
        left = fields.locator('[name="fishboneDirection"][value="left"]')
        right = fields.locator('[name="fishboneDirection"][value="right"]')
        expect(left).to_be_checked()
        right.check()
        expect(right).to_be_checked()
        canvas.focus()
        mirrored = snapshot()
        assert mind(mirrored)["fishboneDirection"] == "right"
        menu("undo")
        assert "fishboneDirection" not in mind(snapshot())
        menu("redo")
        assert snapshot() == mirrored
        load(mirrored)
        select("项目计划")
        menu("fit")
        assert page.evaluate("paintedLabels['实施步骤'][0] > paintedLabels['项目计划'][0]")
        expect(map_fields().locator('[name="fishboneDirection"][value="right"]')).to_be_checked()
        if shots:
            page.screenshot(path=shots / "fishbone-right.png")
        page.set_viewport_size({"width": 430, "height": 760})
        page.emulate_media(color_scheme="dark")
        expect(page.locator("html")).to_have_attribute("data-workspace-theme", "dark")
        load(project_fixture(matrix=True))
        choose_layout("matrix")
        assert mind(snapshot())["layout"] == "matrix"
        expect(panel).to_be_visible()
        assert panel.bounding_box()["width"] < canvas.bounding_box()["width"]
        toggle = page.locator("#toggle-mind-properties")
        toggle.click()
        expect(panel).to_be_hidden()
        expect(toggle).to_be_focused()
        toggle.click()
        expect(panel).to_be_visible()
        assert not errors, errors
        print(f"Verified the chooser, undo/redo, topic navigation, shared outline, reopen and SVG/PDF/PPTX export for {len(LAYOUTS)} layouts.")
        print("Verified calendar dates and on-canvas editing, grid settings, editable matrix and tree-table data, and independently configured nested layouts.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ROOT / "dist/desktop")
    parser.add_argument("--shots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as chrome:
        verify(chrome, args.assets, args.shots)
