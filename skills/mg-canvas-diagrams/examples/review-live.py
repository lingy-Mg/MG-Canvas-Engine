"""Inspect a confirmed Windows workbench via MCP. Writes require explicit target IDs and --apply."""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys
import uuid


def request(method, params, number=None):
    return {"jsonrpc": "2.0", "method": method, "params": params, **({"id": number} if number else {})}


def call(cli, name, **args):
    # The workbench owns the revision and replay log across short stdio connections.
    messages = [
        request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                               "clientInfo": {"name": "map-it-out-review", "version": "1"}}, 1),
        request("notifications/initialized", {}),
        request("tools/list", {}, 2),
        request("tools/call", {"name": name, "arguments": args}, 3),
    ]
    data = "".join(json.dumps(m, ensure_ascii=False) + "\n" for m in messages).encode()
    proc = subprocess.run([cli, "mcp", "--stdio"], input=data, capture_output=True, timeout=60,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if proc.returncode:
        raise RuntimeError(proc.stderr.decode("utf-8", "replace") or "MCP exited. Inspect the board before retrying.")
    replies = {r["id"]: r["result"] if "result" in r else r for r in map(json.loads, proc.stdout.splitlines()) if "id" in r}
    for i in (1, 2, 3):
        if i not in replies or "error" in replies[i]:
            raise RuntimeError(replies.get(i, "No reply. Re-read the board before retrying."))
    needed = {"canvas_read", "canvas_edit", "canvas_plan", "canvas_audit", "canvas_media", "canvas_snapshot"}
    if not needed.issubset(t["name"] for t in replies[2]["tools"]):
        raise RuntimeError("This workbench lacks review tools. Check the running window and CLI version.")
    payload = replies[3]["structuredContent"]
    if not payload["ok"]:
        raise RuntimeError(payload)
    if name == "canvas_snapshot":
        block = next(b for b in replies[3]["content"] if b["type"] == "image" and b["mimeType"] == "image/png")
        return base64.b64decode(block["data"], validate=True)
    return payload


def safe_improvement(before, after):
    # Compare IDs as well as counts. A new collision elsewhere must not be traded for a fixed one.
    def issues(review):
        return {(item["code"], tuple(sorted(item["ids"])), json.dumps(item.get("cell"), sort_keys=True))
                for item in review["issues"]}
    return (all(not r["truncated"] and not r["incomplete"] for r in (before, after))
            and issues(after) < issues(before) and after["total"] < before["total"])


def review(opts):
    def tool(name, **args):
        return call(opts.cli, name, **args)

    state = tool("canvas_read", limit=1)
    board, rev = state["board"], state["revision"]
    if board["id"] != opts.board_id or state["busy"] or state["blockingReasons"]:
        raise RuntimeError({"board": board, "revision": rev, "blockingReasons": state["blockingReasons"]})
    criteria = {"minGap": opts.gap, "minFontPx": opts.min_font_px, "zoom": opts.zoom, "limit": 100}
    before = tool("canvas_audit", baseRevision=rev, includeGroups=True, includeMedia=True, **criteria)
    result = {"board": board, "revision": rev, "before": before, "applied": False}
    if opts.out:
        opts.out.mkdir(parents=True, exist_ok=False)
        (opts.out / "before.png").write_bytes(tool("canvas_snapshot", baseRevision=rev, maxEdge=2048))
    if opts.repair_id:
        plan = tool("canvas_plan", baseRevision=rev, repairIds=opts.repair_id, **criteria)
        result["skipped"] = plan["skipped"]
        ops = result["proposed"] = plan["operations"]
        if ops:
            trial = tool("canvas_plan", baseRevision=rev, operations=ops, **criteria)
            result["predicted"] = trial["after"]
            safe = (all(o["id"] in opts.repair_id and
                        (o == {"op": "fitTableRows", "id": o["id"]} or
                         o["op"] == "update" and set(o["fields"]) <= {"at", "origin", "height", "width"})
                        for o in ops)
                    and safe_improvement(trial["before"], trial["after"]))
            result["improves"] = safe
            if opts.apply and safe:
                write = dict(baseRevision=rev, operationId=str(uuid.uuid4()), label="AI 排版修正", operations=ops)
                if opts.out:
                    (opts.out / "request.json").write_text(json.dumps(write, ensure_ascii=False), encoding="utf-8")
                receipt = tool("canvas_edit", **write)
                result["applied"] = receipt["changed"]
                result["operationId"] = write["operationId"]
                rev = result["revision"] = receipt["revision"]
                after = result["after"] = tool("canvas_audit", baseRevision=rev, **criteria)
                result["verifiedImprovement"] = safe_improvement(before, after)
                if opts.out:
                    (opts.out / "after.png").write_bytes(tool("canvas_snapshot", baseRevision=rev, maxEdge=2048))
    data = json.dumps(result, ensure_ascii=False, indent=2)
    if opts.out:
        (opts.out / "review.json").write_text(data, encoding="utf-8")
    print(data)
    if opts.apply and not result.get("verifiedImprovement"):
        return 3
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, required=True, help="Path to the matching mgcanvas.exe")
    parser.add_argument("--board-id", required=True)
    parser.add_argument("--repair-id", action="append", help="Editable object ID. Repeat for multiple targets.")
    parser.add_argument("--apply", action="store_true", help="Commit only an improvement on the full board")
    parser.add_argument("--zoom", type=float, default=1)
    parser.add_argument("--gap", type=int, default=12)
    parser.add_argument("--min-font-px", type=float, default=12)
    parser.add_argument("--out", type=Path, help="New local directory for viewport PNGs and a JSON report")
    args = parser.parse_args()
    if args.apply and not args.repair_id:
        parser.error("--apply requires --repair-id")
    try:
        sys.exit(review(args))
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
