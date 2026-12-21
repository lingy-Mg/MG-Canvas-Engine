"""Render an editable v3 board or save a new copy. Python standard library only."""

import argparse
from base64 import b64decode, b64encode
from hashlib import sha256
from html import escape, unescape
import json
from pathlib import Path
import re
import sys
import zlib

from project_file import PROJECT_LIMIT, new_output


TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "inline-board.html"
ENGINE = TEMPLATE.with_suffix(".js")
INLINE_BYTES = 1_000_000


def require(ok, message):
    if not ok:
        raise ValueError(message)


def fields(row, required, optional=""):
    require(isinstance(row, dict) and set(required.split()) <= row.keys()
            and row.keys() <= set((required + " " + optional).split()),
            "字段不属于对话画板，请用完整工具处理，保留原工程。")


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", value)
            and value not in {"constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
                              "toLocaleString", "toString", "valueOf"}, "不支持的 ID。")
    return value


def point(value):
    fields(value, "x y")
    require(all(type(v) is int and abs(v) < 2**53 for v in value.values()), "需要整数世界坐标。")


def check_topics(topics):
    require(isinstance(topics, list) and topics, "脑图缺少主题。")
    parents = {}
    for topic in topics:
        require(isinstance(topic, dict) and isinstance(topic.get("text"), str), "请检查主题文字。")
        key = identifier(topic.get("id"))
        require(key not in parents and "childIds" not in topic, "检查主题 ID 和 parentId。")
        parent = topic.get("parentId")
        parents[key] = identifier(parent) if parent is not None else None
    require(list(parents.values()).count(None) == 1, "每棵脑图需要一个根主题。")
    done = set()
    for key in parents:
        path = set()
        while key is not None and key not in done:
            require(key in parents and key not in path, "父主题不存在或形成循环。")
            path.add(key)
            key = parents[key]
        done.update(path)
    return parents


def check_board(board):
    # The bundled native decoder validates geometry and styles before editing. This portable
    # entry point checks supported data, identity and references even with no runtime installed.
    fields(board, "format version id objects", "title fileName theme baseVersion")
    require(board["format"] == "mg-canvas.project" and type(board["version"]) is int
            and board["version"] == 3, "需要易读工程 v3。")
    identifier(board["id"])
    require(all(isinstance(board.get(key, ""), str) for key in ("title", "fileName", "theme")), "名称需要文本。")
    rows = board["objects"]
    require(isinstance(rows, list) and rows, "画板缺少对象。")
    objects, maps = {}, {}
    for row in rows:
        require(isinstance(row, dict) and identifier(row.get("id")) not in objects, "请检查对象和重复 ID。")
        require("interaction" not in row and "assetId" not in row, "交互组件和资源请用完整工具处理。")
        key, kind = row["id"], row.get("kind")
        objects[key] = row
        if kind == "mindmap":
            point(row.get("origin"))
            maps[key] = check_topics(row.get("topics"))
        elif kind in ("shape", "text", "section"):
            point(row.get("at"))
            require(all(type(row.get(k, 1)) is int and row.get(k, 1) > 0 for k in ("width", "height")),
                    "请检查节点尺寸。")
        else:
            require(kind == "connector", "请用完整工具保留未支持的对象。")
        require(all(isinstance(row.get(k, ""), str) for k in ("label", "title", "text")), "请检查文字。")
    for link in rows:
        if link["kind"] != "connector":
            continue
        for end in (link.get("from"), link.get("to")):
            if isinstance(end, str):
                require(end in objects and objects[end]["kind"] == "shape", "连线端点无效。")
            elif isinstance(end, dict) and end.get("kind") == "anchor":
                target = identifier(end.get("objectId"))
                require(target in objects and target != link["id"], "连线目标无效。")
                if "topicId" in end:
                    require(identifier(end["topicId"]) in maps.get(target, {}), "主题端点无效。")
            else:
                require(isinstance(end, dict) and end.get("kind") == "free", "连线端点无效。")
                point(end.get("point"))


def encode(board):
    return json.dumps(board, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def revision(board):
    return sha256(encode(board).encode()).hexdigest()


def apply_edits(board, request):
    fields(request, "format version id base title fileName changes")
    require(type(request["version"]) is int and request["version"] == 1
            and request["id"] == board["id"] and request["base"] == revision(board),
            "初始画板与编辑请求不一致，请使用原对话对应的预览或原始易读工程。")
    require(isinstance(request["changes"], list), "需要修改列表。")
    objects = {obj["id"]: obj for obj in board["objects"]}
    topics = {}
    for edit in request["changes"]:
        fields(edit, "id fields", "topicId")
        obj = objects.get(identifier(edit["id"]))
        require(obj is not None, "找不到修改对象。")
        kind = obj["kind"]
        if "topicId" in edit:
            require(kind == "mindmap", "需要脑图。")
            if obj["id"] not in topics:
                topics[obj["id"]] = {t["id"]: t for t in obj["topics"]}
            obj = topics[obj["id"]].get(identifier(edit["topicId"]))
            require(obj is not None, "找不到修改主题。")
            kind = "topic"
        values = edit["fields"]
        fields(values, "", {"shape": "at label fill stroke", "text": "at text", "section": "title",
                            "mindmap": "origin", "topic": "text", "connector": "label"}[kind])
        for key, value in values.items():
            if key in ("at", "origin"):
                point(value)
            else:
                require(isinstance(value, str), "修改值需要文本。")
                if key in ("fill", "stroke"):
                    require(re.fullmatch("#[a-fA-F0-9]{6}", value), "需要 #RRGGBB 颜色。")
                if key == "title":
                    require(value.strip() and not re.search(r"[\r\n]", value) and
                            len(value.encode("utf-16-le")) <= 240, "请检查区域标题。")
        obj.update(values)
    return {**board, "title": request["title"], "fileName": request["fileName"]}


def read_input(path):
    if path == "-":
        raw = sys.stdin.buffer.read(PROJECT_LIMIT+1)
    else:
        with Path(path).open("rb") as source:
            raw = source.read(PROJECT_LIMIT+1)
    require(len(raw) <= PROJECT_LIMIT, "输入超出工程读取范围。")
    text = raw.decode("utf-8-sig")
    if Path(path).suffix.lower() == ".html":
        # Read only the original data node. Never execute the preview.
        match = re.search(r'<div class="mg-data" hidden>([^<]*)</div>', text)
        require(match, "找不到预览中的初始工程。")
        text = unescape(match.group(1))
        if text.startswith("zlib:"):
            inflater = zlib.decompressobj()
            raw = inflater.decompress(b64decode(text[5:], validate=True), PROJECT_LIMIT+1)
            require(len(raw) <= PROJECT_LIMIT and inflater.eof and not inflater.unused_data, "预览数据损坏或过大。")
            text = raw.decode()
    return json.loads(text)


def render(board, output, offline):
    require(output.suffix.lower() == ".html", "预览文件应使用 .html 扩展名。")
    template = TEMPLATE.read_text(encoding="utf-8")
    # The host reads a literal HTML fragment. Keep JSON string escapes inside the text node.
    data = encode(board)
    payload = escape(data, quote=False).replace("\\", "&#92;")
    engine = ENGINE.read_text(encoding="utf-8")
    template = (template.replace("/* mg-engine */", engine)
                .replace("<!--board-revision-->", revision(board)))
    if not offline and len(template.encode()) + len(payload.encode()) >= INLINE_BYTES:
        # Preserve every object when a raw project would exceed the conversation budget.
        payload = "zlib:" + b64encode(zlib.compress(data.encode())).decode("ascii")
    fragment = template.replace("<!--board-data-->", payload)
    if not offline:
        require(len(fragment.encode()) < INLINE_BYTES, "超出对话预览容量，请加 --offline 保留完整画板。")
    if offline:
        fragment = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
                    '<meta name="viewport" content="width=device-width,initial-scale=1">'
                    '<meta name="color-scheme" content="light dark"><title>图个明白 · 画板编辑器</title>'
                    '<body style="max-width:1024px;margin:4vh auto;padding:0 8px">'
                    + fragment + '</body></html>')
    with new_output(output) as tmp:
        tmp.write_bytes(fragment.encode())
    return output


def save(board, directory):
    name = board.get("fileName", "")
    require(name.endswith(".mgcanvas"), "需要 .mgcanvas 文件名。")
    stem = name[:-9]
    require(0 < len(stem) <= 80 and stem == stem.strip() and not stem.endswith(".")
            and not re.search(r'[<>:"/\\|?*\x00-\x1f]', stem)
            and not re.match(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)", stem, re.I),
            "文件名不能含目录、保留名或特殊字符。")
    for index in range(1, 1001):
        output = directory / (stem + (f" ({index})" if index > 1 else "") + ".mgcanvas")
        data = encode({**board, "fileName": output.name})
        require(len(data.encode()) <= PROJECT_LIMIT, "超出工程文件大小。")
        try:
            with new_output(output) as tmp:
                tmp.write_text(data, encoding="utf-8")
            return output
        except FileExistsError:
            continue
    raise ValueError("同名文件太多，请换名。")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    preview = commands.add_parser("render")
    preview.add_argument("input", help="v3 JSON file or - for stdin")
    preview.add_argument("--out", required=True, type=Path)
    preview.add_argument("--offline", action="store_true", help="Wrap as a standalone browser editor")
    copy = commands.add_parser("save")
    copy.add_argument("input", help="v3 JSON file or - for stdin")
    copy.add_argument("--base", type=Path, help="Original HTML fragment or v3 board for an edit request")
    copy.add_argument("--dir", type=Path, default=Path.cwd())
    args = parser.parse_args()
    try:
        board = read_input(args.input)
        if isinstance(board, dict) and board.get("format") == "mg-canvas.inline-edits":
            require(args.action == "save" and args.base, "增量另存需要 --base 指定初始预览或原始工程。")
            original = read_input(args.base)
            check_board(original)
            board = apply_edits(original, board)
        check_board(board)
        output = render(board, args.out, args.offline) if args.action == "render" else save(board, args.dir)
        print(json.dumps({"path": str(output.resolve()), "objects": len(board["objects"])}, ensure_ascii=False))
    except (OSError, ValueError, RecursionError, zlib.error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
