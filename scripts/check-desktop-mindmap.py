"""Exercise mind-map files, project exports and attachments through native dialogs."""
import argparse
import base64
import ctypes
from ctypes import wintypes
from io import BytesIO
import json
import os
from pathlib import Path
from runpy import run_path
import shutil
import socket
import subprocess
import tempfile
import uuid
import xml.etree.ElementTree as ET
import zipfile

import comtypes.client
from PIL import Image
from playwright.sync_api import expect, sync_playwright


helpers = run_path(str(Path(__file__).with_name("check-desktop-recovery.py")))
workbench_menu, dismiss_file_dialog, wait_for = (helpers[name] for name in ("workbench_menu", "dismiss_file_dialog", "wait_for"))
ROOT_TITLE = "项目发布 & 验收"
WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
PACKAGE_REL = "http://schemas.openxmlformats.org/package/2006/relationships"


def word_fixture(path):
    def tag(name, body):
        return f'<w:{name} xmlns:w="{WORD}">{body}</w:{name}>'

    def relations(*parts):
        return f'<Relationships xmlns="{PACKAGE_REL}">' + "".join(
            f'<Relationship Id="rId{i}" Type="{REL}{kind}" Target="{target}"/>'
            for i, (kind, target) in enumerate(parts, 1)) + "</Relationships>"

    def paragraph(text, props=""):
        return f"<w:p><w:pPr>{props}</w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>"

    def number(level):
        return f'<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="4"/></w:numPr>'

    def style(style_id, props):
        return f'<w:style w:type="paragraph" w:styleId="{style_id}"><w:name w:val="{style_id}"/>{props}</w:style>'

    types = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' \
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' \
            '<Default Extension="xml" ContentType="application/xml"/>' + "".join(
        f'<Override PartName="/word/{file}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"/>'
        for file, kind in (("outline", "document.main"), ("styles", "styles"), ("numbering", "numbering"))) + "</Types>"
    body = paragraph("项目发布 &amp; 验收", '<w:pStyle w:val="Chapter"/>') + \
        paragraph("发布流程", '<w:outlineLvl w:val="1"/>') + \
        paragraph("审批确认", number(0)) + \
        paragraph("系统 &lt;检查&gt;", '<w:pStyle w:val="NestedList"/>') + \
        paragraph("打印核对", number(2)) + paragraph("保存归档", number(0)) + \
        "<w:sdt><w:sdtContent>" + paragraph("附加说明") + "</w:sdtContent></w:sdt>"
    styles = style("Top", '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>') + \
        style("Chapter", '<w:basedOn w:val="Top"/>') + \
        style("NestedList", '<w:pPr><w:numPr><w:numId w:val="4"/></w:numPr></w:pPr>')
    numbering = '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="1"><w:pStyle w:val="NestedList"/>' \
        '</w:lvl></w:abstractNum><w:num w:numId="4"><w:abstractNumId w:val="0"/></w:num>'
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as docx:
        docx.writestr("[Content_Types].xml", types)
        docx.writestr("_rels/.rels", relations(("officeDocument", "word/outline.xml")))
        docx.writestr("word/_rels/outline.xml.rels", relations(("styles", "styles.xml"), ("numbering", "numbering.xml")))
        docx.writestr("word/outline.xml", tag("document", f"<w:body>{body}</w:body>"))
        docx.writestr("word/styles.xml", tag("styles", styles))
        docx.writestr("word/numbering.xml", tag("numbering", numbering))


def choose_file(pid, title, path, suggested=None):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
    user32.FindWindowW.restype = wintypes.HWND
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.GetDlgItem.restype = wintypes.HWND
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]

    def find():
        hwnd = user32.FindWindowW("#32770", title)
        owner = wintypes.DWORD()
        if hwnd and user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner)) and owner.value == pid:
            return hwnd

    hwnd = wait_for(find)
    uia = comtypes.client.GetModule("UIAutomationCore.dll")
    automation = comtypes.client.CreateObject(uia.CUIAutomation, interface=uia.IUIAutomation)
    root = automation.ElementFromHandle(hwnd)
    if suggested is not None:
        expected_names = (suggested, Path(suggested).stem)
        fields = automation.CreatePropertyCondition(uia.UIA_ControlTypePropertyId, uia.UIA_EditControlTypeId)

        def filename_fields():
            edits = root.FindAll(uia.TreeScope_Descendants, fields)
            for i in range(edits.Length):
                field = edits.GetElement(i)
                pattern = field.GetCurrentPattern(uia.UIA_ValuePatternId)
                if pattern:
                    yield field, pattern.QueryInterface(uia.IUIAutomationValuePattern)

        def proposed_name():
            return next(((field, value) for field, value in filename_fields() if value.CurrentValue in expected_names), None)

        try:
            field, value = wait_for(proposed_name, timeout=6)
        except AssertionError as error:
            raise AssertionError(title, expected_names, [value.CurrentValue for _, value in filename_fields()]) from error
        field.SetFocus()
        value.SetValue(str(path))
        assert user32.PostMessageW(hwnd, 0x0111, 1, user32.GetDlgItem(hwnd, 1) or 0)  # WM_COMMAND / IDOK
    else:
        # Select the Explorer item so the dialog tracks it as the actual file choice.
        names = automation.CreateOrCondition(
            automation.CreatePropertyCondition(uia.UIA_NamePropertyId, path.name),
            automation.CreatePropertyCondition(uia.UIA_NamePropertyId, path.stem),
        )

        def fixture_item():
            rows = root.FindAll(uia.TreeScope_Descendants, names)
            for i in range(rows.Length):
                row = rows.GetElement(i)
                if row.GetCurrentPattern(uia.UIA_SelectionItemPatternId):
                    return row

        item = wait_for(fixture_item)
        default = item.GetCurrentPattern(uia.UIA_InvokePatternId)
        if default:
            default.QueryInterface(uia.IUIAutomationInvokePattern).Invoke()
        else:
            item.GetCurrentPattern(uia.UIA_LegacyIAccessiblePatternId).QueryInterface(
                uia.IUIAutomationLegacyIAccessiblePattern).DoDefaultAction()
    wait_for(lambda: not find())


def tree(item):
    topics = item["topics"]

    def visit(topic_id):
        leaf = topics[topic_id]
        return (leaf["text"], [visit(child) for child in leaf["childIds"]])

    return visit(item["rootId"])


def verify(cli, gui, work, attachments_only=False):
    project = work / "接收项目.mgcanvas"
    binary = b"\x00\xff\x1f\x0aattachment"
    files = {"file": ("连接配置.rdp", binary), "empty": ("空文件", b"")}
    attachments = {key: {"id": key, "kind": "attachment", "name": name, "assetId": key + "-data",
                         "at": {"x": 0, "y": index * 80}, "width": 272, "height": 54, "rotation": 0}
                   for index, (key, (name, _)) in enumerate(files.items())}
    assets = {key + "-data": {"id": key + "-data", "mime": "application/octet-stream", "byteLength": len(data)}
              for key, (_, data) in files.items()}
    project.write_text(json.dumps({"format": "mg-canvas.project", "version": 1, "document": {
        "schemaVersion": 1, "id": "mind-file-qa", "theme": "paper", "objects": attachments,
        "order": list(attachments), "assets": assets}, "assets": {
        key + "-data": base64.b64encode(data).decode("ascii") for key, (_, data) in files.items()}}), encoding="utf-8")
    markdown = work / "发布笔记.md"
    markdown.write_text("# Markdown 发布方案\n\n## 需求\n\n- 测试环境\n  - 检查连接\n\n## 上线\n", encoding="utf-8")
    opml = work / "部门协作.opml"
    opml.write_text('<?xml version="1.0" encoding="UTF-16"?><opml version="2.0"><head><title>部门计划 &amp; 协作</title></head>'
                    '<body><outline text="周会"><outline title="反馈"/></outline><outline text="迭代"/></body></opml>', encoding="utf-16")
    word = work / "发布 班组.docx"
    word_fixture(word)
    broken = work / "坏文件.opml"
    broken.write_text("<opml><body><outline text='误写'></body>", encoding="utf-8")

    env = os.environ | {"MGCANVAS_INSTANCE": f"desktop-mindmap-test-{uuid.uuid4()}"}
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    launch_env = env | {"WEBVIEW2_USER_DATA_FOLDER": str(work / "profile"),
                        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={port}"}

    def read():
        call = subprocess.run([cli, "read", "--stdin"], env=env, cwd=work, capture_output=True, timeout=25,
                              input=b'{"kind":"mindmap","detail":"full"}')
        return json.loads(call.stdout)

    def maps(count):
        def ready():
            state = read()
            if (state.get("ok") and state["board"]["id"] == "mind-file-qa"
                    and not state["blockingReasons"] and state["total"] == count):
                return state
        return wait_for(ready)

    process = subprocess.Popen([gui, project], cwd=work, env=launch_env)
    try:
        blank = maps(0)
        with sync_playwright() as pw:
            browser = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=15_000)
            page = browser.contexts[0].pages[0]
            errors, downloads = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("download", lambda download: downloads.append(download.suggested_filename))
            canvas = page.locator("#canvas")
            page.locator("#fit").click()
            view = maps(0)["viewport"]

            def click_arrow(key):
                item = attachments[key]
                arrow = {"x": item["at"]["x"] + item["width"] - 27, "y": item["at"]["y"] + item["height"] / 2}
                canvas.click(position={axis: point * view["zoom"] + view["offset"][axis] for axis, point in arrow.items()})

            click_arrow("file")
            dismiss_file_dialog(process.pid, "保存附件")
            page.wait_for_function("!document.getElementById('mind-import-file').disabled")
            assert not (work / files["file"][0]).exists()
            for key, (name, data) in files.items():
                click_arrow(key)
                choose_file(process.pid, "保存附件", work / name, name)
                expect(page.locator("#canvas-notice")).to_have_text("已保存附件 · " + name)
                assert (work / name).read_bytes() == data
            assert maps(0)["revision"] == blank["revision"]
            assert not downloads and not errors, (downloads, errors)
            if attachments_only:
                return

            workbench_menu(page, "mind-export-pdf")
            expect(page.locator("#canvas-notice")).to_contain_text("没有可导出的脑图")
            workbench_menu(page, "mind-import-file")
            dismiss_file_dialog(process.pid, "导入脑图文件")
            assert maps(0)["revision"] == blank["revision"]

            for count, (path, expected) in enumerate([
                (markdown, ("Markdown 发布方案", [("需求", [("测试环境", [("检查连接", [])])]), ("上线", [])])),
                (opml, ("部门计划 & 协作", [("周会", [("反馈", [])]), ("迭代", [])])),
                (word, (ROOT_TITLE, [("发布流程", [("审批确认", [("系统 <检查>", [("打印核对", [])])]), ("保存归档", []), ("附加说明", [])])])),
            ], 1):
                workbench_menu(page, "mind-import-file")
                choose_file(process.pid, "导入脑图文件", path)
                try:
                    state = maps(count)
                except AssertionError as error:
                    raise AssertionError(path.name, page.locator("#canvas-notice").text_content(), errors, read()) from error
                selected = state["selection"]["ids"]
                assert len(selected) == 1, selected
                item = next(entry["object"] for entry in state["objects"] if entry["id"] == selected[0])
                assert tree(item) == expected, (path.name, tree(item))
                if count == 1:
                    workbench_menu(page, "undo")
                    maps(0)
                    workbench_menu(page, "redo")
                    assert maps(1)["objects"][0]["object"] == item

            workbench_menu(page, "mind-import-file")
            choose_file(process.pid, "导入脑图文件", broken)
            expect(page.locator("#canvas-notice")).to_contain_text("导入脑图失败")
            current = maps(3)
            assert current["revision"] == state["revision"] and current["selection"]["ids"] == [item["id"]]

            workbench_menu(page, "mind-export-svg")
            dismiss_file_dialog(process.pid, "导出脑图为 SVG")
            page.wait_for_function("!document.getElementById('mind-import-file').disabled")
            revision = maps(3)["revision"]
            for label, extension in (("PDF", "pdf"), ("SVG", "svg"), ("PowerPoint", "pptx")):
                workbench_menu(page, "mind-export-" + extension)
                file = work / f"{ROOT_TITLE}.{extension}"
                choose_file(process.pid, f"导出脑图为 {label}", file, f"{ROOT_TITLE}.{extension}")
                wait_for(lambda: file.exists() and file.stat().st_size > 0)
                page.wait_for_function("!document.getElementById('mind-import-file').disabled")
                assert maps(3)["revision"] == revision

            workbench_menu(page, "project-export-markdown")
            dismiss_file_dialog(process.pid, "导出画布为 Markdown")
            page.wait_for_function("!document.getElementById('mind-import-file').disabled")
            workbench_menu(page, "project-export-markdown")
            exported = project.with_suffix(".md")
            choose_file(process.pid, "导出画布为 Markdown", exported, project.stem + ".md")
            wait_for(lambda: exported.exists() and exported.stat().st_size > 0)
            document = exported.read_text(encoding="utf-8")
            assert document.startswith(f"# {project.stem}\n")
            assert all(f"### {topic}" in document for topic in ("Markdown 发布方案", "部门计划 & 协作", ROOT_TITLE))
            assert maps(3)["revision"] == revision

            original = project.read_bytes()
            workbench_menu(page, "project-export")
            dismiss_file_dialog(process.pid, "导出工程文件")
            page.wait_for_function("() => !document.getElementById('mind-import-file').disabled")
            assert maps(3)["revision"] == revision
            for command, action, suffix in (("project-export", "导出工程文件", "副本"),
                                            ("project-export-editable", "导出易读工程", "易读")):
                file = work / f"{project.stem} - {suffix}.mgcanvas"
                workbench_menu(page, command)
                choose_file(process.pid, action, file, file.name)
                expect(page.locator("#canvas-notice")).to_have_text("已导出工程 · " + file.name)
                verified = subprocess.run([cli, "verify", "--file", file], env=env, cwd=work,
                                          capture_output=True, check=True, timeout=25)
                assert json.loads(verified.stdout)["ok"]
                assert zipfile.is_zipfile(file) == (suffix == "副本")
                assert maps(3)["revision"] == revision and project.read_bytes() == original
            assert not downloads, downloads

            page.locator("#mind-edit").click()
            field = page.locator("textarea:focus")
            expect(field).to_have_value(ROOT_TITLE)
            field.fill(ROOT_TITLE + "（修改后）")
            field.press("Enter")
            workbench_menu(page, "save")
            wait_for(lambda: "修改后" in project.read_text(encoding="utf-8"))
            workbench_menu(page, "window-close")
            assert process.wait(timeout=20) == 0
            assert not errors, errors

        process = subprocess.Popen([gui, project], cwd=work, env=launch_env)
        reopened = next(entry["object"] for entry in maps(3)["objects"] if entry["id"] == item["id"])
        assert tree(reopened)[0] == ROOT_TITLE + "（修改后）"
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)


def verify_files(work, evidence):
    svg = work / f"{ROOT_TITLE}.svg"
    svg_root = ET.parse(svg).getroot()
    ns = {"s": "http://www.w3.org/2000/svg"}
    assert svg_root.findtext("s:title", namespaces=ns) == ROOT_TITLE
    labels = ["".join(label.itertext()) for label in svg_root.findall(".//s:text", ns)]
    assert ROOT_TITLE in labels and "系统 <检查>" in labels and "打印核对" in labels, labels
    assert "Markdown 发布方案" not in labels and svg_root.findall(".//s:path", ns)
    pdf = work / f"{ROOT_TITLE}.pdf"
    assert pdf.read_bytes().startswith(b"%PDF-")
    pptx = work / f"{ROOT_TITLE}.pptx"
    with zipfile.ZipFile(pptx) as archive:
        assert archive.testzip() is None
        assert "ppt/slides/slide1.xml" in archive.namelist()
        slide = ET.fromstring(archive.read("ppt/slides/slide1.xml"))
        assert any(node.get("descr") == ROOT_TITLE for node in slide.iter())
        images = [name for name in archive.namelist() if name.startswith("ppt/media/") and name.endswith(".png")]
        assert len(images) == 1, images
        with Image.open(BytesIO(archive.read(images[0]))) as image:
            assert min(image.size) > 160 and len(image.getcolors(100_000)) > 100
            if evidence:
                image.save(evidence / "powerpoint-embedded.png")
    if evidence:
        for source in (svg, pdf, pptx, work / "发布 班组.docx"):
            shutil.copyfile(source, evidence / source.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", required=True, type=Path)
    parser.add_argument("--gui", required=True, type=Path)
    parser.add_argument("--evidence-dir", type=Path)
    parser.add_argument("--attachments-only", action="store_true", help="run only the native attachment checks")
    args = parser.parse_args()
    evidence = args.evidence_dir
    if evidence:
        evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="mgcanvas-mindmap-test-", ignore_cleanup_errors=True) as temporary:
        work = Path(temporary)
        verify(args.cli.resolve(strict=True), args.gui.resolve(strict=True), work, args.attachments_only)
        if not args.attachments_only:
            verify_files(work, evidence)
    if args.attachments_only:
        print("Verified native attachment filenames, original bytes, empty files and cancellation.")
        return
    print("Verified native attachment saving and cancellation, outline imports, project reopening, undo/redo and document exports.")


if __name__ == "__main__":
    main()
