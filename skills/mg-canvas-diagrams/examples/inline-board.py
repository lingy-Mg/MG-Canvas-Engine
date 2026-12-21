"""Portable Map It Out workbench. Standard-library MCP Apps server and offline export."""

import argparse
from base64 import b64decode, b64encode
from collections import OrderedDict
import gzip
import json
from pathlib import Path
import re
import secrets
import sys
from zipfile import BadZipFile

from project_file import PROJECT_LIMIT, asset_entry, new_output, open_package


ENGINE = Path(__file__).resolve().parents[1] / "assets" / "workspace.html.gz"
URI = "ui://mg-canvas/workspace.html"
MIME = "text/html;profile=mcp-app"
CHUNK = 192 * 1024
ERRORS = (OSError, ValueError, KeyError, TypeError, RecursionError, BadZipFile)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def check_project(board):
    # The workbench decodes the full native schema. No duplicate list of editable
    # fields, supported objects, topics or styles lives in the transport.
    require(isinstance(board, dict) and board.get("format") == "mg-canvas.project"
            and type(board.get("version")) is int, "请使用 .mgcanvas 工程。")
    if board["version"] == 3:
        require(isinstance(board.get("objects"), list) and isinstance(board.get("id"), str), "缺少画板对象。")
    else:
        require(board["version"] == 1 and isinstance(board.get("document"), dict)
                and isinstance(board.get("assets"), dict), "无法识别工程版本。")


def load_board(path):
    with open_package(path) as (board, archive):
        if archive is not None:
            # Rehydrate the v1 envelope for the same decoder used by the workbench.
            board = {**board, "format": "mg-canvas.project", "version": 1, "assets": {
                key: b64encode(archive.read(asset_entry(key))).decode("ascii")
                for key in board["document"]["assets"]
            }}
        check_project(board)
        data = encode(board).encode()
        require(len(data) <= PROJECT_LIMIT, "解包后的画板超过工程读取上限。")
        return data


def workbench(data=None):
    with gzip.open(ENGINE, "rt", encoding="utf-8") as source:
        html = source.read()
    marker = "<!-- mgcanvas-input -->"
    require(html.count(marker) == 1, "请更新完整技能包。")
    mode = " data-mcp" if data is None else ""
    value = "" if data is None else data.decode().replace("<", "\\u003c")
    return html.replace(marker, f'<script id="mgcanvas-embed" type="application/json"{mode}>{value}</script>')


def render(source, output):
    require(output.suffix.lower() == ".html", "请使用 .html 扩展名。")
    html = workbench(load_board(source))
    with new_output(output) as tmp:
        tmp.write_bytes(html.encode())
    return {"path": str(output.resolve())}


def check_name(name):
    require(isinstance(name, str) and 0 < len(name) <= 80 and name == name.strip()
            and not name.endswith(".") and not re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
            and not re.match(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)", name, re.I),
            "请输入有效的文件名，不含目录。")


def save_copy(data, name, directory):
    check_name(name)
    board = json.loads(data)
    check_project(board)
    require(board["version"] == 3, "工作台应提供完整易读工程。")
    for number in range(1, 1001):
        path = directory / (name + (f" ({number})" if number > 1 else "") + ".mgcanvas")
        output = encode({**board, "title": name, "fileName": path.name}).encode()
        require(len(output) <= PROJECT_LIMIT, "工程过大。")
        try:
            with new_output(path) as staged:
                staged.write_bytes(output)
                require(staged.read_bytes() == output, "副本回读失败。")
            return {"path": str(path)}
        except FileExistsError:
            continue
    raise ValueError("同名文件太多，请换名。")


def tool(name, description, properties, ui, read_only=True):
    return {"name": name, "description": description,
            "inputSchema": {"type": "object", "properties": properties,
                            "required": list(properties), "additionalProperties": False},
            "_meta": {"ui": ui}, "annotations": {"readOnlyHint": read_only, "destructiveHint": False,
                                                  "openWorldHint": False}}


STRING = {"type": "string"}
NUMBER = {"type": "integer", "minimum": 0}
APP = {"visibility": ["app"]}
TOOLS = [
    tool("show_board", "在对话中预览本机 .mgcanvas 工程，点编辑展开图个明白工作台。传入已生成工程的绝对路径。",
         {"path": STRING}, {"resourceUri": URI}),
    tool("board_read", "读取当前预览的一段工程数据。", {"ticket": STRING, "offset": NUMBER}, APP),
    tool("board_save_copy", "用户点击另存为后，在原工程目录创建新副本，绝不覆盖。",
         {"ticket": STRING, "upload": STRING, "name": STRING, "size": NUMBER, "offset": NUMBER, "data": STRING},
         APP, False),
]


class Boards:
    """Bounded local sessions. The view can only save beside its own source."""

    def __init__(self):
        self.sessions = OrderedDict()

    def call(self, method, args):
        spec = next((item for item in TOOLS if item["name"] == method), None)
        require(spec and isinstance(args, dict) and set(args) == set(spec["inputSchema"]["required"]),
                "请求字段不匹配。")
        if method == "show_board":
            path = Path(args["path"])
            require(path.is_absolute() and path.suffix.lower() == ".mgcanvas" and path.is_file()
                    and not path.is_symlink(), "需要已有 .mgcanvas 工程的绝对路径。")
            path = path.resolve(strict=True)
            data = load_board(path)
            while self.sessions and (len(self.sessions) >= 32 or
                                     sum(len(s["data"]) + len(s["parts"]) for s in self.sessions.values())
                                     + len(data) > 2 * PROJECT_LIMIT):
                self.sessions.popitem(last=False)
            ticket = secrets.token_urlsafe(24)
            self.sessions[ticket] = {"data": data, "directory": path.parent, "parts": bytearray()}
            return {"ticket": ticket, "size": len(data), "directory": str(path.parent)}
        ticket = args["ticket"]
        require(ticket in self.sessions, "本次预览已过期，请重新打开工程。")
        state = self.sessions[ticket]
        self.sessions.move_to_end(ticket)
        offset = args["offset"]
        require(type(offset) is int and offset >= 0, "无效的分段位置。")
        if method == "board_read":
            require(offset < len(state["data"]), "读取范围无效。")
            return {"data": b64encode(state["data"][offset:offset+CHUNK]).decode("ascii")}
        check_name(args["name"])
        size = args["size"]
        require(type(size) is int and 0 < size <= PROJECT_LIMIT and isinstance(args["data"], str)
                and len(args["data"]) <= CHUNK*4//3, "工程数据长度无效。")
        chunk = b64decode(args["data"], validate=True)
        require(0 < len(chunk) == min(size-offset, CHUNK), "工程数据不完整。")
        identity = (args["upload"], args["name"], size)
        if offset == 0:
            state.update(upload=identity, parts=bytearray())
        require(state.get("upload") == identity and offset == len(state["parts"]), "副本传输顺序不匹配。")
        require(sum(len(s["parts"]) for s in self.sessions.values()) + len(chunk) <= 2*PROJECT_LIMIT,
                "同时保存的工程过多，请重试。")
        state["parts"].extend(chunk)
        if len(state["parts"]) < size:
            return {"received": len(state["parts"])}
        data, state["parts"] = state["parts"], bytearray()
        state.pop("upload")
        return save_copy(data, args["name"], state["directory"])


def respond(boards, method, params):
    if method == "initialize":
        requested = params.get("protocolVersion")
        return {"protocolVersion": requested if requested in ("2024-11-05", "2025-03-26", "2025-06-18",
                                                             "2025-11-25") else "2025-11-25",
                "serverInfo": {"name": "mg-canvas", "version": "1.0.0"},
                "capabilities": {"tools": {}, "resources": {}}}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "resources/templates/list":
        return {"resourceTemplates": []}
    resource = {"uri": URI, "name": "图个明白", "mimeType": MIME}
    if method == "resources/list":
        return {"resources": [resource]}
    if method == "resources/read":
        require(params.get("uri") == URI, "未知工作台。")
        return {"contents": [{**resource, "text": workbench(), "_meta": {
            "ui": {"prefersBorder": True, "csp": {"connectDomains": [], "resourceDomains": []}},
            "openai/ui": {"availableDisplayModes": ["inline", "fullscreen"]}}}]}
    if method == "tools/call":
        try:
            result = boards.call(params["name"], params.get("arguments"))
            message = result.get("path") or ("画板可编辑。未显示时可生成离线工作台。" if "ticket" in result else "OK")
            return {"content": [{"type": "text", "text": message}], "structuredContent": result}
        except ERRORS as error:
            return {"isError": True, "content": [{"type": "text", "text": str(error)}]}
    raise NotImplementedError(method)


def serve():
    boards = Boards()
    for line in sys.stdin.buffer:
        request_id = None
        try:
            request = json.loads(line)
            require(isinstance(request, dict) and request.get("jsonrpc") == "2.0"
                    and isinstance(request.get("params", {}), dict), "无效的 JSON-RPC 请求。")
            if "id" not in request:
                continue
            request_id = request["id"]
            response = {"result": respond(boards, request["method"], request.get("params", {}))}
        except NotImplementedError:
            response = {"error": {"code": -32601, "message": "Method not found"}}
        except ERRORS as error:
            response = {"error": {"code": -32602, "message": str(error)}}
        sys.stdout.buffer.write((encode({"jsonrpc": "2.0", "id": request_id, **response})+"\n").encode())
        sys.stdout.buffer.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("serve", help="Start the local MCP Apps server over stdio")
    preview = commands.add_parser("render", help="Generate a standalone, offline workbench")
    preview.add_argument("input", type=Path)
    preview.add_argument("--out", required=True, type=Path)
    preview.add_argument("--offline", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    try:
        if args.action == "serve":
            serve()
        else:
            print(encode(render(args.input, args.out)))
    except ERRORS as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
