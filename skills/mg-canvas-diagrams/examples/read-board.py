"""Print a compact board directory, a Markdown topic tree, or an asset inventory."""

import argparse
from collections import Counter, defaultdict
from heapq import nlargest
from itertools import islice
from pathlib import Path
from zipfile import BadZipFile

from project_file import export_asset, open_package


def topic_tree(item):
    rows = item["topics"]
    if isinstance(rows, dict):
        return item["rootId"], rows, {key: row["childIds"] for key, row in rows.items()}
    topics = {row["id"]: row for row in rows}
    children = defaultdict(list)
    for row in rows:
        children[row.get("parentId")].append(row["id"])
    root, = children[None]
    return root, topics, children


def short(text):
    line = " ".join(text.split())
    return line if len(line) <= 72 else line[:71] + "…"


def select(entries, value, noun):
    matches = []
    for key, label in entries:
        if key == value:
            return key
        if label == value:
            matches.append(key)
    if len(matches) == 1:
        return matches[0]
    if matches:
        raise ValueError(f"Multiple {noun} titles match. Choose an ID: " + ", ".join(matches[:12]))
    raise ValueError(f"Unknown {noun}: {value}")


def tree_lines(root, topics, children, max_depth, show_ids):
    pending = [(root, 0)]
    seen = set()
    while pending:
        key, depth = pending.pop()
        if key in seen:
            raise ValueError("Repeated topic in branch: " + key)
        seen.add(key)
        prefix = "# " if depth == 0 else "  " * (depth - 1) + "- "
        continuation = "\n" + "  " * max(1, depth)
        lines = topics[key]["text"].replace("\r\n", "\n").replace("\r", "\n").split("\n")
        yield prefix + continuation.join(lines) + (f" [{key}]" if show_ids else "") + ("\n" if depth == 0 else "")
        if max_depth is None or depth < max_depth:
            pending.extend((child, depth + 1) for child in reversed(children.get(key, [])))


def overview(objects, maps, show_ids):
    for item in objects:
        key = item["id"]
        suffix = f" [{key}]" if show_ids else ""
        if key in maps:
            root, topics, children = maps[key]
            branches = children.get(root, [])
            labels = [short(topics[child]["text"]) for child in branches[:6]]
            if len(branches) > 6:
                labels.append(f"另 {len(branches) - 6} 支")
            yield "- " + short(topics[root]["text"]) + suffix + ((" · " + " / ".join(labels)) if labels else "")
        elif item["kind"] == "section":
            yield "- 区域 · " + short(item.get("title", "未命名区域")) + suffix
    # Older free-form boards often draw headings as text rather than section objects.
    text_items = (item for item in objects if item["kind"] == "text" and item.get("text"))
    prominent = nlargest(7, text_items, key=lambda item: item.get("fontSize", 16))
    for item in prominent:
        yield "- 文字摘录 · " + short(item["text"]) + (f' [{item["id"]}]' if show_ids else "")
    labels = (short(item["label"]) + (f' [{item["id"]}]' if show_ids else "")
              for item in objects if item["kind"] == "shape" and item.get("label"))
    sample = list(islice(labels, 3))
    if sample:
        yield "- 形状摘录 · " + " / ".join(sample)


def asset_lines(document, objects):
    metas = document.get("assets", {})
    owners = defaultdict(list)
    for item in objects:
        if item.get("assetId"):
            name = item.get("name") or item.get("label")
            owners[item["assetId"]].append(item["id"] + (" " + short(name) if name else ""))
    for meta in metas.values() if isinstance(metas, dict) else metas:
        key = meta["id"]
        size = (f'{meta["byteLength"]} B' if "byteLength" in meta
                else f'{meta["pixelWidth"]}×{meta["pixelHeight"]}')
        refs = owners[key]
        sample = refs[:6] + ([f"另 {len(refs) - 6} 处"] if len(refs) > 6 else [])
        yield f'- {key} · {meta["mime"]} · {size} · ' + (", ".join(sample) or "无对象引用")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--map", help="Map object ID or exact root title")
    mode.add_argument("--assets", action="store_true", help="List media metadata and references")
    mode.add_argument("--asset", help="Export one resource by ID, using --out")
    parser.add_argument("--out", type=Path, help="New output file for the selected resource")
    parser.add_argument("--branch", help="Topic ID or exact title in the selected map")
    parser.add_argument("--depth", help="Depth relative to the selected root, or all")
    parser.add_argument("--ids", action="store_true", help="Include IDs in the outline")
    parser.add_argument("--offset", type=int, default=0)
    parser.add_argument("--limit", type=int, default=80)
    args = parser.parse_args()
    if (args.asset is None) != (args.out is None):
        parser.error("--asset and --out must be used together")
    if (args.branch is not None or args.depth is not None) and args.map is None:
        parser.error("--branch and --depth require --map")
    if args.offset < 0 or args.limit < 1:
        parser.error("--offset must be nonnegative and --limit must be positive")
    try:
        with open_package(args.file) as (package, archive):
            if args.asset is not None:
                size = export_asset(args.out, package, archive, args.asset)
                print(f"{args.asset} · {size} B · {args.out}")
                return
            document = package.get("document", package)
            objects = document["objects"]
            if isinstance(objects, dict):
                objects = [objects[key] for key in document["order"]]
            if args.assets:
                if not document.get("assets"):
                    print("没有图片或附件。")
                    return
                rows = asset_lines(document, objects)
            else:
                maps = {item["id"]: topic_tree(item) for item in objects if item["kind"] == "mindmap"}
                if args.map is None:
                    print("# " + short(package.get("title") or document["id"]))
                    print(" · ".join(f"{kind} ×{n}" for kind, n in Counter(o["kind"] for o in objects).items()))
                    rows = overview(objects, maps, args.ids)
                else:
                    key = select(((k, ts[r]["text"]) for k, (r, ts, _) in maps.items()), args.map, "map")
                    root, topics, children = maps[key]
                    depth = args.depth if args.depth is not None else ("all" if args.branch is not None else "1")
                    max_depth = None if depth == "all" else int(depth)
                    if max_depth is not None and max_depth < 0:
                        parser.error("--depth must be nonnegative or all")
                    if args.branch is not None:
                        root = select(((k, t["text"]) for k, t in topics.items()), args.branch, "topic")
                    rows = tree_lines(root, topics, children, max_depth, args.ids)
            page = islice(rows, args.offset, None)
            for row in islice(page, args.limit):
                print(row)
            if next(page, None) is not None:
                print(f"\n… 续读 --offset {args.offset + args.limit}")
    except (AttributeError, BadZipFile, KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
