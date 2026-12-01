"""Append the portable native mind map to a new copy of a Map It Out export."""

import argparse
import json
from pathlib import Path
import re
import uuid
from zipfile import BadZipFile

from project_file import open_package, write_new_copy


SAFE_INTEGER = 2**53 - 1
SEED = Path(__file__).with_name("native-map.mgcanvas")
PROTOTYPE_NAMES = {
    "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
    "toLocaleString", "toString", "valueOf", "__defineGetter__", "__defineSetter__",
    "__lookupGetter__", "__lookupSetter__", "__proto__",
}


def editable_map(mindmap):
    rows = []
    pending = [(mindmap["rootId"], None)]
    while pending:
        topic_id, parent_id = pending.pop()
        topic = mindmap["topics"][topic_id].copy()
        children = topic.pop("childIds")
        if parent_id is not None:
            topic["parentId"] = parent_id
        rows.append(topic)
        pending.extend((child, topic_id) for child in reversed(children))
    result = {key: value for key, value in mindmap.items() if key not in {"rootId", "topics"}}
    result["topics"] = rows
    return result


def append_map(source, output, map_id, x, y):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", map_id) or map_id in PROTOTYPE_NAMES:
        raise ValueError("Invalid map ID.")
    if abs(x) > SAFE_INTEGER or abs(y) > SAFE_INTEGER:
        raise ValueError("Map origin must use safe integer world coordinates.")

    with open_package(SEED) as (seed, _):
        mindmap = seed["document"]["objects"]["mind-delivery"]
    mindmap.update(id=map_id, origin={"x": x, "y": y})
    with open_package(source) as (package, archive):
        document = package.get("document", package)
        insert_map(document, mindmap)
        size = write_new_copy(output, package, archive)
    return {"path": str(output.resolve()), "boardId": document["id"], "mapId": map_id,
            "rootId": mindmap["rootId"], "bytes": size}


def insert_map(document, mindmap):
    native = isinstance(document["objects"], dict)
    if native:
        occupied = set(document["objects"]) | set(document["assets"])
        occupied.update(document.get("flowGroups", {}).get("members", {}))
    else:
        occupied = {item["id"] for item in document["objects"]}
        occupied.update(item["id"] for item in document.get("assets", []))
        occupied.update(document.get("groups", {}))
    map_id = mindmap["id"]
    if map_id in occupied:
        raise ValueError(f"ID is already used by an object, asset or group: {map_id}")

    if native:
        document["objects"][map_id] = mindmap
        document["order"].append(map_id)
    else:
        document["objects"].append(editable_map(mindmap))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="Existing desktop export")
    parser.add_argument("--out", type=Path, required=True, help="New .mgcanvas path")
    parser.add_argument("--id", default="mindmap-" + str(uuid.uuid4()), help="Free object ID")
    parser.add_argument("--x", type=int, required=True, help="Empty area, world X")
    parser.add_argument("--y", type=int, required=True, help="Empty area, world Y")
    args = parser.parse_args()
    try:
        result = append_map(args.source, args.out, args.id, args.x, args.y)
    except (AttributeError, BadZipFile, KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
