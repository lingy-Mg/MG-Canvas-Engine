"""Inspect a confirmed Windows workbench via MCP. Writes require explicit target IDs and --apply."""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys
import uuid
from contextlib import contextmanager, suppress
from queue import Empty, Queue
from threading import Thread
import time


def request(method, params, number=None):
    return {"jsonrpc": "2.0", "method": method, "params": params, **({"id": number} if number else {})}


@contextmanager
def session(cli):
    # One process, one handshake, one catalog. Do not replay a write after a timeout.
    proc = subprocess.Popen([cli, "mcp", "--stdio"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    replies = Queue()
    serial = 0

    def read_lines():
        try:
            for line in proc.stdout:
                replies.put(line)
        finally:
            replies.put(None)

    def send(method, params, notify=False):
        nonlocal serial
        serial += 1
        body = request(method, params, None if notify else serial)
        proc.stdin.write((json.dumps(body, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
        proc.stdin.flush()
        if notify:
            return
        deadline = time.monotonic() + 60
        while True:
            try:
                line = replies.get(timeout=max(0, deadline - time.monotonic()))
            except Empty:
                raise RuntimeError("MCP timeout. Re-read the board before retrying.") from None
            if line is None:
                raise RuntimeError("MCP closed. Check the CLI and re-read the board before retrying.")
            reply = json.loads(line)
            if "id" not in reply and "method" in reply:
                continue
            if reply.get("id") != serial or "result" not in reply:
                raise RuntimeError(reply.get("error", "Unexpected MCP reply. Inspect the board before retrying."))
            return reply["result"]

    def call(name, **args):
        reply = send("tools/call", {"name": name, "arguments": args})
        payload = reply["structuredContent"]
        if not payload["ok"]:
            raise RuntimeError(payload)
        if name == "canvas_snapshot":
            block = next(b for b in reply["content"] if b["type"] == "image" and b["mimeType"] == "image/png")
            return base64.b64decode(block["data"], validate=True)
        return payload

    reader = Thread(target=read_lines, daemon=True)
    reader.start()
    try:
        send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                            "clientInfo": {"name": "map-it-out-review", "version": "2"}})
        send("notifications/initialized", {}, notify=True)
        fields = {t["name"]: t["inputSchema"]["properties"] for t in send("tools/list", {})["tools"]}
        needed = {"canvas_read", "canvas_edit", "canvas_plan", "canvas_audit", "canvas_media", "canvas_snapshot"}
        if not needed.issubset(fields):
            raise RuntimeError("This workbench lacks review tools. Check the running window and CLI version.")
        yield call, fields
    finally:
        with suppress(BrokenPipeError):
            proc.stdin.close()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        reader.join(timeout=1)
        proc.stdout.close()


def safe_improvement(before, after):
    # Compare IDs as well as counts. A new collision elsewhere must not be traded for a fixed one.
    def issues(review):
        return {(item["code"], tuple(sorted(item["ids"])), json.dumps(item.get("cell"), sort_keys=True))
                for item in review["issues"]}
    return (all(not r["truncated"] and not r["incomplete"] for r in (before, after))
            and issues(after) < issues(before) and after["total"] < before["total"])


def review(opts):
    with session(opts.cli) as (tool, fields):
        return inspect_board(opts, tool, fields)


def inspect_board(opts, tool, fields):
    status = "status" in fields["canvas_read"].get("detail", {}).get("enum", [])
    state = tool("canvas_read", **({"detail": "status"} if status else {"limit": 1}))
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
            retain = opts.apply and "retain" in fields["canvas_plan"] and "planId" in fields["canvas_edit"]
            trial = tool("canvas_plan", baseRevision=rev, operations=ops, **criteria, **({"retain": True} if retain else {}))
            result["predicted"] = trial["after"]
            safe = (all(o["id"] in opts.repair_id and
                        (o == {"op": "fitTableRows", "id": o["id"]} or
                         o["op"] == "update" and set(o["fields"]) <= {"at", "origin", "height", "width"})
                        for o in ops)
                    and safe_improvement(trial["before"], trial["after"]))
            result["improves"] = safe
            if opts.apply and safe:
                batch = {"planId": trial["planId"]} if retain else {"operations": ops}
                write = dict(baseRevision=rev, operationId=str(uuid.uuid4()), label="AI 排版修正", **batch)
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
    if opts.brief:
        summary = {**result}
        for phase in ("before", "predicted", "after"):
            if phase in result:
                audit = result[phase]
                summary[phase] = {k: audit[k] for k in ("total", "counts", "truncated", "incomplete")}
                summary[phase]["sample"] = [{k: v for k, v in item.items() if k not in ("bounds", "hint")}
                                            for item in audit["issues"][:3]]
        data = json.dumps(summary, ensure_ascii=False, separators=(",", ":"))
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
    parser.add_argument("--brief", action="store_true", help="Print counts and samples. Keep full evidence with --out.")
    parser.add_argument("--out", type=Path, help="New local directory for viewport PNGs and a JSON report")
    args = parser.parse_args()
    if args.apply and not args.repair_id:
        parser.error("--apply requires --repair-id")
    try:
        sys.exit(review(args))
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
