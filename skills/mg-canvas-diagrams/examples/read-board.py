"""Read a board directory, topic tree, calendar, notes, tables, programs, layers or media."""

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from heapq import nlargest
from itertools import islice
from pathlib import Path
from unicodedata import normalize
from zipfile import BadZipFile

if sys.platform == "darwin" and Path(__file__).resolve().parent.parent.name == "Resources":
    sys.dont_write_bytecode = True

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


def walk_topics(root, children, max_depth=None):
    pending = [(root, 0)]
    seen = set()
    while pending:
        key, depth = pending.pop()
        if key in seen:
            raise ValueError("Repeated topic in branch: " + key)
        seen.add(key)
        yield key, depth
        if max_depth is None or depth < max_depth:
            pending.extend((child, depth + 1) for child in reversed(children.get(key, [])))


def task_states(package, map_id, root, topics, children):
    # Legacy JSON stores dates and completion outside the topic objects.
    flags = package.get("topicCompletions", {}).get(map_id, {})
    dates = package.get("topicDates", {}).get(map_id, {})
    tasks = package.get("topicTasks", {}).get(map_id, {})
    ends = package.get("topicEndDates", {}).get(map_id, {})
    states = {}
    # Resolve the whole branch before applying output depth or pagination.
    for key, _ in reversed(list(walk_topics(root, children))):
        child_ids = children.get(key, [])
        done = (all(states[child][0] for child in child_ids) if child_ids
                else topics[key].get("completed", flags.get(key)) is True)
        start = topics[key].get("date", dates.get(key))
        end = topics[key].get("endDate", ends.get(key))
        task = topics[key].get("task", tasks.get(key, {}))
        work = topics[key].get("work", {})
        details = [f"{start} 至 {end}" if start and end else start, task.get("owner", work.get("owner"))]
        progress = task.get("progress", work.get("progress"))
        if not child_ids and not done and progress:
            details.append(str(progress) + "%")
        if task.get("predecessors"):
            details.append("前置 " + ", ".join(task["predecessors"]))
        states[key] = (done, " · ".join(filter(None, details)))
    return states


def tree_lines(root, topics, children, max_depth, show_ids, tasks=None):
    for key, depth in walk_topics(root, children, max_depth):
        prefix = "# " if depth == 0 else "  " * (depth - 1) + "- "
        continuation = "\n" + "  " * max(1, depth)
        lines = topics[key]["text"].replace("\r\n", "\n").replace("\r", "\n").split("\n")
        if tasks is not None:
            done, date = tasks[key]
            prefix += "[x] " if done else "[ ] "
            if date:
                prefix += date + " · "
        yield prefix + continuation.join(lines) + (f" [{key}]" if show_ids else "") + ("\n" if depth == 0 else "")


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
        elif item["kind"] == "attachment" and item.get("web"):
            web = item["web"]
            entry = web.get("entry") or web.get("path")
            title = f" · {short(entry)}" if entry else ""
            count = f" · {len(web['files'])} 个文件" if web.get("kind") == "project" else ""
            yield f"- Web 组件 · {web['kind']}{title}{count}{suffix}"
        elif item["kind"] == "gantt":
            yield "- 甘特图 · " + short(item["title"]) + suffix + f" · {len(item['tasks'])} 行"
        elif item["kind"] == "calendar":
            yield "- 日历 · " + item["month"] + suffix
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


def calendar_page(item, month, offset, limit):
    # A day is the pagination unit so that its three independent sources stay together.
    entries = item["entries"]
    labels = item.get("holidays", {})
    tasks = defaultdict(list)
    for member in item.get("taskLinks", []):
        task = {k: member[k] for k in ("key", "text", "progress", "owner", "endDate") if k in member}
        if "group" in member:
            task["linkId"] = member["group"]
        tasks[member["date"]].append(task)
    dates = sorted(day for day in entries.keys() | labels.keys() | tasks.keys()
                   if month is None or day[:7] == month)
    days = [{"date": day, "entries": entries.get(day, ""), "holiday": labels.get(day, ""),
             "tasks": tasks.get(day, [])} for day in dates[offset:offset + limit]]
    end = offset + len(days)
    return {"id": item["id"], "displayMonth": item["month"], "days": days,
            "total": len(dates), "nextOffset": end if end < len(dates) else None}


def card_media(item):
    if item["kind"] != "shape":
        return
    content = item.get("content")
    # Older v1 writers encoded card styles in the stroke for pre-v9 documents.
    prefix = "mgcanvas:card-style/1:"
    stroke = item.get("stroke", "")
    if content is None and item.get("shape") == "rect" and stroke.startswith(prefix):
        try:
            pair = json.loads(stroke[len(prefix):])
        except ValueError:
            return
        if isinstance(pair, list) and len(pair) == 2:
            content = pair[1]
    if not isinstance(content, dict) or content.get("kind") not in ("markdown", "tier"):
        return
    tag = "榜单" if content["kind"] == "tier" else "Markdown"
    for media in content.get("media", []):
        yield media["assetId"], tag + " " + short(media["path"])


def asset_lines(document, objects):
    metas = document.get("assets", {})
    owners = defaultdict(list)
    for item in objects:
        if item.get("web", {}).get("files"):
            web = item["web"]
            for file in web["files"]:
                mark = "入口" if file["path"] == web["entry"] else "资源"
                owners[file["assetId"]].append(item["id"] + " · Web " + mark + " " + short(file["path"]))
        elif item.get("assetId"):
            name = item.get("name") or item.get("label")
            owners[item["assetId"]].append(item["id"] + (" " + short(name) if name else ""))
        for asset_id, ref in card_media(item):
            owners[asset_id].append(item["id"] + " · " + ref)
    for name, definition in document.get("componentDefinitions", {}).items():
        for key in definition["members"].get("assets", {}):
            owners[key].append("组件 " + short(name))
    for meta in metas.values() if isinstance(metas, dict) else metas:
        key = meta["id"]
        size = (f'{meta["byteLength"]} B' if "byteLength" in meta
                else f'{meta["pixelWidth"]}×{meta["pixelHeight"]}')
        refs = owners[key]
        sample = refs[:6] + ([f"另 {len(refs) - 6} 处"] if len(refs) > 6 else [])
        yield f'- {key} · {meta["mime"]} · {size} · ' + (", ".join(sample) or "无对象引用")


def layer_lines(document, objects):
    # Direct membership only. Bound lines and whole-group edits are resolved by the engine.
    groups = document.get("groups", document.get("flowGroups", {}).get("members", {}))
    locked = set(document.get("lockedIds", document.get("layerLocks", {}).get("ids", [])))
    for key, members in groups.items():
        yield f"- group [{key}] · " + ", ".join(members)
    for item in objects:
        key = item["id"]
        yield f'- {item["kind"]} [{key}]' + (" · savedLock" if key in locked else "")


def element_notes(package, objects):
    flow_notes = package.get("flowNotes", {})
    topic_notes = package.get("topicNotes", {})
    for item in objects:
        key = item["id"]
        if item["kind"] == "mindmap":
            root, topics, children = topic_tree(item)
            legacy = topic_notes.get(key, {})
            for topic_id, _ in walk_topics(root, children):
                topic = topics[topic_id]
                if note := topic.get("note", legacy.get(topic_id)):
                    yield ((topics[root]["text"], key), (topic["text"], topic_id)), note
        elif item["kind"] in ("shape", "connector") and not item.get("content"):
            if note := item.get("note", flow_notes.get(key)):
                yield ((item.get("label") or ("连线" if item["kind"] == "connector" else "流程节点"), key),), note


def note_lines(package, objects, query, full):
    needle = normalize("NFC", query.strip()).casefold()
    for refs, note in element_notes(package, objects):
        searchable = "\n".join([note, *(field for ref in refs for field in ref)])
        if needle and needle not in normalize("NFC", searchable).casefold():
            continue
        target = " / ".join(f"{short(label)} [{key}]" for label, key in refs)
        if full:
            yield f"- {target}\n\n" + "\n".join("    " + line if line else "" for line in note.split("\n")) + "\n"
        else:
            yield f"- {target} · {short(note)}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--map", help="Map object ID or exact root title")
    mode.add_argument("--calendar", help="Calendar object ID. Page by date across months, keeping text, labels and tasks separate")
    parser.add_argument("--month", help="Filter --calendar by start date month YYYY-MM")
    mode.add_argument("--automation", action="store_true", help="Page through program owners, variable names and bindings without values or code")
    mode.add_argument("--components", action="store_true", help="List reusable component names, parameter labels and usage counts without source or state")
    mode.add_argument("--tables", action="store_true", help="JSON matrices of exact native table text in layer order. Page by table.")
    mode.add_argument("--assets", action="store_true", help="List media metadata and references")
    mode.add_argument("--layers", action="store_true", help="Direct group membership then layers bottom to top with saved locks")
    mode.add_argument("--asset", help="Export one resource by ID, using --out")
    mode.add_argument("--notes", action="store_true", help="List notes on flow objects and mind map topics")
    parser.add_argument("--out", type=Path, help="New output file for the selected resource")
    parser.add_argument("--query", help="Filter notes by label, ID or note text; requires --notes")
    parser.add_argument("--full", action="store_true", help="Include full note text; requires --notes")
    parser.add_argument("--branch", help="Topic ID or exact title in the selected map")
    parser.add_argument("--depth", help="Depth relative to the selected root, or all")
    parser.add_argument("--ids", action="store_true", help="Include IDs in the outline")
    parser.add_argument("--tasks", action="store_true", help="Show effective completion and dates in a --map outline")
    parser.add_argument("--offset", type=int, default=0)
    parser.add_argument("--limit", type=int, default=80)
    args = parser.parse_args()
    if (args.asset is None) != (args.out is None):
        parser.error("--asset and --out must be used together")
    if args.month is not None:
        if args.calendar is None:
            parser.error("--month requires --calendar")
        if not re.fullmatch(r"(?!0000)[0-9]{4}-(0[1-9]|1[0-2])", args.month):
            parser.error("Expected --month YYYY-MM")
    if (args.branch is not None or args.depth is not None or args.tasks) and args.map is None:
        parser.error("--branch, --depth and --tasks require --map")
    if (args.query is not None or args.full) and not args.notes:
        parser.error("--query and --full require --notes")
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
            if args.calendar is not None:
                item = next((o for o in objects if o["kind"] == "calendar" and o["id"] == args.calendar), None)
                if item is None:
                    raise ValueError("Unknown calendar: " + args.calendar)
                print(json.dumps(calendar_page(item, args.month, args.offset, args.limit), ensure_ascii=False))
                return
            if args.automation:
                automation = document.get("automation", {})
                nodes = automation.get("nodes", {})
                page = []
                for key, node in islice(nodes.items(), args.offset, args.offset + args.limit):
                    program = node.get("program", {})
                    page.append({"id": key, "keys": list(node.get("data", {})),
                                 "bindings": list(node.get("bindings", {})),
                                 **{k: program[k] for k in ("language", "event") if k in program}})
                end = args.offset + len(page)
                print(json.dumps({"globals": list(automation.get("globals", {})), "modules": list(automation.get("modules", {})),
                                  "boardProgram": "program" in automation, "nodes": page, "total": len(nodes),
                                  "nextOffset": end if end < len(nodes) else None}, ensure_ascii=False, separators=(",", ":")))
                return
            if args.components:
                definitions = document.get("componentDefinitions", {})
                linked = Counter(item.get("interaction", {}).get("definition") for item in objects)
                page = []
                for name, entry in islice(definitions.items(), args.offset, args.offset + args.limit):
                    members = entry["members"]
                    owner = members["objects"][entry["owner"]].get("interaction", {})
                    labels = entry.get("labels", {})
                    page.append({"name": name, "memberCount": len(members["order"]), "linkedCount": linked[name],
                                 "parameters": {key: labels.get(key, key) for key in owner.get("parameters", {})}})
                end = args.offset + len(page)
                print(json.dumps({"components": page, "total": len(definitions),
                                  "nextOffset": end if end < len(definitions) else None},
                                 ensure_ascii=False, separators=(",", ":")))
                return
            if args.tables:
                tables = [item for item in objects if item["kind"] == "table"]
                page = tables[args.offset:args.offset + args.limit]
                values = {item["id"]: [[cell if isinstance(cell, str) else cell["text"] for cell in row]
                                       for row in item["cells"]] for item in page}
                end = args.offset + len(page)
                print(json.dumps({"boardId": document["id"], "tables": values, "total": len(tables),
                                  "offset": args.offset, "nextOffset": end if end < len(tables) else None},
                                 ensure_ascii=False))
                return
            if args.assets:
                if not document.get("assets"):
                    print("没有图片或附件。")
                    return
                rows = asset_lines(document, objects)
            elif args.layers:
                rows = layer_lines(document, objects)
            elif args.notes:
                rows = note_lines(package, objects, args.query or "", args.full)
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
                    tasks = task_states(package, key, root, topics, children) if args.tasks else None
                    rows = tree_lines(root, topics, children, max_depth, args.ids, tasks)
            page = islice(rows, args.offset, None)
            for row in islice(page, args.limit):
                print(row)
            if next(page, None) is not None:
                print(f"\n… 续读 --offset {args.offset + args.limit}")
    except (AttributeError, BadZipFile, KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
