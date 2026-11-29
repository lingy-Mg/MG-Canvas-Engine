"""Append the portable native mind map to a new copy of an MG Canvas export."""

import argparse
import json
from pathlib import Path
import re
import uuid


PROJECT_LIMIT = 72 * 1024 * 1024
SAFE_INTEGER = 2**53 - 1
SEED = Path(__file__).with_name("native-map.mgcanvas")
PROTOTYPE_NAMES = {
    "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
    "toLocaleString", "toString", "valueOf", "__defineGetter__", "__defineSetter__",
    "__lookupGetter__", "__lookupSetter__", "__proto__",
}


def read_package(path):
    with path.open("rb") as stream:
        data = stream.read(PROJECT_LIMIT + 1)
    if len(data) > PROJECT_LIMIT:
        raise ValueError("Project exceeds the desktop 72 MiB limit.")
    package = json.loads(data.decode("utf-8-sig"))
    version = package.get("version")
    if package.get("format") != "mg-canvas.project" or type(version) is not int or version not in (1, 3):
        raise ValueError("Expected a legacy (1) or editable (3) .mgcanvas project.")
    return package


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

    package = read_package(source)
    legacy = package["version"] == 1
    document = package["document"] if legacy else package
    if legacy:
        occupied = set(document["objects"]) | set(document["assets"])
        occupied.update(document.get("flowGroups", {}).get("members", {}))
    else:
        occupied = {item["id"] for item in document["objects"]}
        occupied.update(item["id"] for item in document.get("assets", []))
        occupied.update(document.get("groups", {}))
    if map_id in occupied:
        raise ValueError(f"ID is already used by an object, asset or group: {map_id}")

    mindmap = read_package(SEED)["document"]["objects"]["mind-delivery"]
    mindmap.update(id=map_id, origin={"x": x, "y": y})
    if legacy:
        document["objects"][map_id] = mindmap
        document["order"].append(map_id)
    else:
        document["objects"].append(editable_map(mindmap))
    payload = json.dumps(package, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    encoded = payload.encode("utf-8", errors="backslashreplace")
    if len(encoded) > PROJECT_LIMIT:
        raise ValueError("Output exceeds the desktop 72 MiB limit.")

    with output.open("xb") as stream:
        stream.write(encoded)
    return {"path": str(output.resolve()), "boardId": document["id"], "mapId": map_id,
            "rootId": mindmap["rootId"], "bytes": len(encoded)}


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
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
