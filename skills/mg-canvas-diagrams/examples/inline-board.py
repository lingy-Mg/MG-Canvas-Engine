"""Render a small editable v3 board or save a new copy. Python standard library only."""

import argparse
from html import escape
import json
from pathlib import Path
import re
import sys

from project_file import new_output


TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "inline-board.html"
LIMIT = 12 * 1024


def require(ok, message):
    if not ok:
        raise ValueError(message)


def fields(row, required, optional=""):
    require(isinstance(row, dict) and set(required.split()) <= row.keys()
            and row.keys() <= set((required + " " + optional).split()),
            "字段不属于轻量画板，请用完整工具处理，保留原工程。")


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", value)
            and value not in {"constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
                              "toLocaleString", "toString", "valueOf"}, "不支持的 ID。")
    return value


def point(value):
    fields(value, "x y")
    require(all(type(v) is int and abs(v) <= 1_000_000 for v in value.values()), "需要整数坐标。")


def caption(value):
    require(isinstance(value, str) and value.strip() and "\r" not in value and
            len(value.encode("utf-16-le")) <= 96, "轻量节点需要 1–48 个字符。")


def check_board(board):
    # Fail closed on objects the template cannot represent. Never simplify an existing file.
    fields(board, "format version id objects", "title fileName")
    require(board["format"] == "mg-canvas.project" and type(board["version"]) is int
            and board["version"] == 3, "需要易读工程 v3。")
    identifier(board["id"])
    require(all(isinstance(board.get(key, ""), str) for key in ("title", "fileName")), "名称需要文本。")
    rows = board["objects"]
    require(isinstance(rows, list) and 1 <= len(rows) <= 36, "需要小型画板。")
    ids, nodes, links = set(), set(), []
    for row in rows:
        require(isinstance(row, dict) and identifier(row.get("id")) not in ids, "请检查对象和重复 ID。")
        ids.add(row["id"])
        if row.get("kind") == "mindmap":
            fields(row, "kind id origin layout topics")
            point(row["origin"])
            topics = row["topics"]
            require(len(rows) == 1 and row["layout"] == "right" and isinstance(topics, list)
                    and 1 <= len(topics) <= 16, "只支持一棵最多 16 个主题的右向脑图。")
            for topic in topics:
                fields(topic, "id text parentId" if nodes else "id text")
                if nodes:
                    require(identifier(topic["parentId"]) in nodes, "父主题须在子主题之前。")
                require(identifier(topic["id"]) not in nodes, "重复主题 ID。")
                nodes.add(topic["id"])
                caption(topic["text"])
            return
        if row.get("kind") == "shape":
            fields(row, "kind id at label", "width height fill stroke cornerRadius")
            nodes.add(row["id"])
            point(row["at"])
            caption(row["label"])
            for key, minimum in (("width", 80), ("height", 40), ("cornerRadius", 0)):
                if key in row:
                    require(type(row[key]) is int and minimum <= row[key] <= 600, "请检查节点尺寸。")
            for key in ("fill", "stroke"):
                if key in row:
                    require(isinstance(row[key], str) and re.fullmatch("#[a-fA-F0-9]{6}", row[key]), "需要 #RRGGBB 颜色。")
        elif row.get("kind") == "connector":
            fields(row, "kind id from to")
            links.append((identifier(row["from"]), identifier(row["to"])))
        else:
            raise ValueError("仅支持普通矩形与绑定线，或单棵右向脑图。")
    require(1 <= len(nodes) <= 12 and all(a in nodes and b in nodes and a != b for a, b in links),
            "请检查节点数（1–12）和连线两端。")


def encode(board):
    data = json.dumps(board, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    require(len(data.encode()) <= LIMIT, "画板过大，请用完整工具。")
    return data


def render(board, output, offline):
    require(output.suffix.lower() == ".html", "预览文件应使用 .html 扩展名。")
    template = TEMPLATE.read_text(encoding="utf-8")
    # The host reads a literal HTML fragment. Keep JSON string escapes inside the text node.
    payload = escape(encode(board), quote=False).replace("\\", "&#92;")
    fragment = template.replace("<!--board-data-->", payload)
    if offline:
        fragment = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
                    '<meta name="viewport" content="width=device-width,initial-scale=1">'
                    '<meta name="color-scheme" content="light dark"><title>图个明白 · 轻量画板</title>'
                    '<body style="max-width:1024px;margin:4vh auto;padding:0 8px">'
                    + fragment + '</body></html>')
    with new_output(output) as tmp:
        tmp.write_text(fragment, encoding="utf-8")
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
    copy.add_argument("--dir", type=Path, default=Path.cwd())
    args = parser.parse_args()
    try:
        if args.input == "-":
            raw = sys.stdin.buffer.read(65537)
        else:
            with Path(args.input).open("rb") as source:
                raw = source.read(65537)
        require(len(raw) <= 65536, "输入过大，请用完整工具。")
        board = json.loads(raw.decode("utf-8-sig"))
        check_board(board)
        output = render(board, args.out, args.offline) if args.action == "render" else save(board, args.dir)
        print(json.dumps({"path": str(output.resolve()), "objects": len(board["objects"])}, ensure_ascii=False))
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
