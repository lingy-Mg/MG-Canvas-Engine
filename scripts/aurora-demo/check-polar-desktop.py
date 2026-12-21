"""Replay the reviewed Chrome batches against a new, isolated Windows WebView2 workspace."""
import argparse
import base64
import json
import os
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "dist/qa/polar"
locate = runpy.run_path(str(ROOT / "skills/mg-canvas-diagrams/examples/sheet-probe.py"))["locate"]


def read(name):
    return json.loads((OUT / (name + ".json")).read_bytes())


def verify(folder, work):
    cli = folder / "mgcanvas.exe"
    gui = folder / "mg-canvas-desktop.exe"
    env = os.environ | {"MGCANVAS_INSTANCE": "polar-" + str(uuid4())}
    launch = env | {"WEBVIEW2_USER_DATA_FOLDER": str(work / "webview")}
    empty = work / "Polaris.mgcanvas"
    empty.write_text(json.dumps({"format":"mg-canvas.project","version":3,"id":"polaris-08","objects":[]}))
    logs = []

    def command(*args, data=b"", check=True):
        r = subprocess.run([cli, *args], env=env, cwd=work, capture_output=True, input=data,
                           timeout=100, creationflags=subprocess.CREATE_NO_WINDOW)
        assert not check or not r.returncode, (r.stdout[:500], r.stderr[:500])
        return r.stdout

    def call(name, file=None, **args):
        requests = [
            {"id":1, "method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},
                                                    "clientInfo":{"name":"polaris-qa","version":"1"}}},
            {"method":"notifications/initialized"},
            {"id":2, "method":"tools/call", "params":{"name":name,"arguments":args}},
        ]
        payload = "".join(json.dumps({"jsonrpc":"2.0"} | m, ensure_ascii=False)+"\n" for m in requests)
        replies = command("mcp", "--stdio", data=payload.encode()).splitlines()
        result = json.loads(replies[-1])["result"]
        receipt = result["structuredContent"]
        assert receipt["ok"] and "base64" not in receipt, str(receipt)[:500]
        if file:
            image = result["content"][1]
            assert image["type"] == "image" and image["mimeType"] == "image/png"
            (OUT / file).write_bytes(base64.b64decode(image["data"]))
        logs.append({"tool":name, "count":len(args.get("operations", [])), "result":receipt})
        return receipt

    def apply(revision, ops, label):
        plan = call("canvas_plan", baseRevision=revision, operations=ops, brief=True, retain=True, minGap=0, minFontPx=0)
        assert not plan["after"]["total"] and not plan["after"]["incomplete"]
        assert plan["scriptTrials"][0]["checkedSteps"] == 20
        return call("canvas_edit", baseRevision=revision, planId=plan["planId"], operationId=label, brief=True)

    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = subprocess.SW_HIDE
    window = subprocess.Popen([gui, empty], env=launch, cwd=work, startupinfo=startup)
    try:
        deadline = monotonic()+50
        while monotonic() < deadline:
            status = json.loads(command("read","--stdin",data=b'{"detail":"status"}',check=False))
            if status.get("board",{}).get("id") == "polaris-08" and not status.get("busy"):
                break
            assert window.poll() is None
            sleep(.25)
        else:
            raise RuntimeError(str(status)[:500])
        before = call("canvas_read",detail="status")
        assert before["board"]["objectCount"] == 0 and before["board"]["id"] == "polaris-08"
        first = apply(before["revision"], read("ops"), "polar-build")
        assert first["added"] == 673
        request = dict(read("frames"), times=[38,40,41], columns=3, maxEdge=1320,
                       world={"x":1160,"y":58,"width":360,"height":452})
        def top(revision,file):
            sheet = call("canvas_snapshot", file=file, baseRevision=revision, **request)
            colors = locate(OUT / file,sheet,"FF5838")
            return min(row["bounds"]["top"] for row in colors if row["pixels"])
        low = top(first["revision"],"windows-before.png")
        second = apply(first["revision"], read("repairs")+read("trials"), "polar-align")
        high = top(second["revision"],"windows-after.png")
        assert low < 100 <= high, (low, high)
        status = call("canvas_read",detail="status")
        assert status["board"]["objectCount"] == first["added"] and status["revision"] == second["revision"]
        assert not call("canvas_read",detail="runtime",ids=["launch"])["instances"]
        exported = work / "export.mgcanvas"
        command("export", "--out", exported)
        assert json.loads(command("verify", "--file", exported))["verified"]
        (OUT / "windows-receipts.json").write_text(json.dumps(logs,ensure_ascii=False,indent=2),encoding="utf8")
        print("Windows stdio MCP: 0 ->",first["added"],"objects, 20 checks per plan. Canopy:",low,"->",high)
    finally:
        if window.poll() is None:
            window.terminate()
            window.wait(timeout=15)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder",type=Path)
    with TemporaryDirectory(prefix="polar-desktop-",ignore_cleanup_errors=True) as directory:
        verify(parser.parse_args().folder.resolve(strict=True), Path(directory))
