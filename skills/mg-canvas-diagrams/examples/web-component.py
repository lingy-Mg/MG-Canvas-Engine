"""Create one portable Web component in a new editable v3 board. Never runs the page."""
import argparse
from base64 import b64encode
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from uuid import uuid4

from project_file import ASSET_LIMIT, write_new_copy


def html(path):
    return path.lower().endswith((".html", ".htm"))


def check_path(path):
    if (len(path.encode("utf-16-le")) > 2048 or re.search(r"[\\:\x00-\x1f\x7f]", path)
            or any(p in ("", ".", "..") for p in path.split("/"))):
        raise ValueError(f"无效的项目相对路径 {path!r}")


def site_files(root):
    # A project contains the published static tree only. Never follow links to
    # other folders or silently bundle a source checkout with local secrets.
    def walk(folder):
        for child in sorted(folder.iterdir()):
            if child.is_symlink() or child.resolve() != child:
                raise ValueError(f"请将链接替换为项目内的实际文件 {child.name}")
            name = child.name.lower()
            if name in (".git", ".hg", ".svn", "node_modules", ".env") or name.startswith(".env."):
                raise ValueError(f"目录含 {child.name}，请指定可分发的静态站点目录")
            if child.is_dir():
                yield from walk(child)
            elif child.is_file():
                yield child
    for index, file in enumerate(walk(root), 1):
        if index > 4096:
            raise ValueError("项目最多包含 4096 个文件")
        path = file.relative_to(root).as_posix()
        check_path(path)
        yield path, file


def make_board(args):
    assets = []
    remaining = ASSET_LIMIT

    def add(source):
        nonlocal remaining
        if isinstance(source, Path):
            with source.open("rb") as stream:
                data = stream.read(remaining + 1)
        else:
            data = source
        remaining -= len(data)
        if remaining < 0:
            raise ValueError("画板资源总量超过 48 MiB")
        key = f"page-asset-{len(assets) + 1}"
        assets.append(dict(id=key, mime="application/octet-stream", byteLength=len(data),
                           base64=b64encode(data).decode("ascii")))
        return key

    if args.url is not None:
        url = args.url.strip()
        target = urlsplit(url)
        if (len(url) > 8192 or target.scheme not in ("http", "https") or not target.hostname
                or target.username is not None or re.search(r"[\s\\\x00-\x1f\x7f]", url)
                or target.hostname.rstrip(".") in ("tauri.localhost", "ipc.localhost", "mgweb.localhost")):
            raise ValueError("请填写不带账号密码的完整 HTTP 或 HTTPS 网址")
        target.port  # Raises on malformed ports.
        web, primary, name = {"kind": "url"}, add(url.encode()), target.hostname
    elif args.html:
        name = args.html.name
        check_path(name)
        if not html(name) or not args.html.is_file() or not args.html.stat().st_size:
            raise ValueError("请选择非空的 HTML 文件")
        web, primary = {"kind": "html", "path": name}, add(args.html)
    else:
        root = args.project.resolve(strict=True)
        files = {path: add(file) for path, file in site_files(root)}
        pages = [path for path in files if html(path)]
        entry = args.entry or next((p for p in ("index.html", "index.htm") if p in pages),
                                   pages[0] if len(pages) == 1 else None)
        if entry not in pages:
            raise ValueError("请用 --entry 指定项目中已有的 HTML 相对路径")
        web = {"kind": "project", "entry": entry,
               "files": [{"path": path, "assetId": key} for path, key in files.items()]}
        primary, name = files[entry], entry.split("/")[-1]
    page = dict(kind="attachment", id="page", name="Web · " + name[:100], at={"x": 0, "y": 0},
                width=640, height=450, rotation=0, assetId=primary, web=web)
    return dict(format="mg-canvas.project", version=3, id="board-" + uuid4().hex,
                title=args.out.stem, objects=[page], assets=assets)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--url")
    source.add_argument("--html", type=Path)
    source.add_argument("--project", type=Path)
    parser.add_argument("--entry", help="HTML path relative to the project root, e.g. guide/index.html")
    parser.add_argument("--out", type=Path, required=True, help="New .mgcanvas file")
    args = parser.parse_args()
    if args.entry and not args.project:
        parser.error("--entry 仅用于 --project")
    if args.out.suffix.lower() != ".mgcanvas" or args.out.exists():
        parser.error("请指定新的 .mgcanvas 文件路径")
    try:
        board = make_board(args)
        write_new_copy(args.out, board, None)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps({"id": "page", "kind": board["objects"][0]["web"]["kind"],
                      "assets": len(board["assets"]), "output": str(args.out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
