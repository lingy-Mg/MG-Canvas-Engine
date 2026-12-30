"""Run two Windows editors on an isolated, never-activated desktop."""
import argparse
import concurrent.futures
import ctypes as C
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import uuid
import win32event
import win32gui
import win32process


def verify(folder, directory):
    cli = folder / "mgcanvas.exe"
    gui = folder / "mg-canvas-desktop.exe"
    name = "MGBoardQA_" + uuid.uuid4().hex
    env = os.environ | {"MGCANVAS_INSTANCE": name, "WEBVIEW2_USER_DATA_FOLDER": str(directory / "webview")}
    user = C.WinDLL("user32", use_last_error=True)
    user.CreateDesktopW.restype = C.c_void_p
    desktop = user.CreateDesktopW(C.c_wchar_p(name), None, None, 0, 0x02000000, None)
    if not desktop:
        raise C.WinError(C.get_last_error())
    processes = []

    def launch(*paths):
        startup = win32process.STARTUPINFO()
        startup.lpDesktop = name
        proc, thread, pid, _ = win32process.CreateProcess(str(gui), subprocess.list2cmdline([gui, *paths]),
            None, None, False, 0, env, str(directory), startup)
        thread.Close()
        processes.append(proc)
        return pid

    def run(*args, data=None):
        cmd = [cli, *args]
        if data is not None:
            cmd.append("--stdin")
        result = subprocess.run(cmd, input=json.dumps(data).encode(), env=env, capture_output=True,
                                creationflags=subprocess.CREATE_NO_WINDOW, timeout=34)
        assert result.stdout, (args, result.stderr)
        return json.loads(result.stdout)

    def opened(count):
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            reply = run("boards")
            if len(reply.get("boards", [])) == count:
                return reply["boards"]
            time.sleep(.2)
        raise AssertionError(reply)

    def call(board, tool, **data):
        reply = run("call", tool, "--board", board["boardId"], "--session", board["sessionId"], data=data)
        assert reply["ok"], (tool, reply)
        return reply

    def wait(board):
        return call(board, "canvas_wait", baseRevision=board["revision"], timeoutMs=9000)

    def edit(board, text):
        return call(board, "canvas_edit", baseRevision=board["revision"], operationId="same-operation-id",
                    operations=[{"op":"node","id":"shared-id","label":text,"x":0,"y":0}])

    try:
        pid = launch()
        first, = opened(1)
        print("First", first, flush=True)
        handles = []
        @C.WINFUNCTYPE(C.c_bool, C.c_void_p, C.c_void_p)
        def collect(hwnd, _):
            if (win32process.GetWindowThreadProcessId(hwnd)[1] == pid and win32gui.IsWindowVisible(hwnd)
                    and win32gui.GetClassName(hwnd) == "Tauri Window"):
                handles.append(hwnd)
            return True
        user.EnumDesktopWindows(C.c_void_p(desktop), collect, None)
        assert len(handles) == 1, handles
        user.ShowWindowAsync(C.c_void_p(handles[0]), 6)
        launch()
        boards = opened(2)
        second, = [b for b in boards if b["sessionId"] != first["sessionId"]]
        print("Second", second, flush=True)
        assert first["boardId"] != second["boardId"] and first["title"] == second["title"]
        active = run("read", data={"detail":"status"})["board"]["id"]
        assert active == second["boardId"] and win32gui.IsIconic(handles[0])
        tools = {t["name"]: t["inputSchema"] for t in run("tools")["tools"]}
        assert "canvas_boards" in tools and "canvas_wait" in tools
        assert "boardId" in tools["canvas_edit"]["properties"]
        for b in boards:
            assert run("read", "--board", b["boardId"], data={"detail":"status"})["revision"] == b["revision"]
        assert run("read","--board","missing")["code"] == "NOT_FOUND"
        assert run("read","--board",first["boardId"],"--session",second["sessionId"])["code"] == "NOT_FOUND"
        requests = [
            {"id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},
             "clientInfo":{"name":"boards-qa","version":"1"}}},
            {"method":"notifications/initialized"},
            {"id":2,"method":"tools/list"},
            {"id":3,"method":"tools/call","params":{"name":"canvas_boards","arguments":{}}},
            {"id":5,"method":"tools/call","params":{"name":"canvas_wait","arguments":{
                "boardId":second["boardId"],"baseRevision":second["revision"],"timeoutMs":1800}}},
            {"id":6,"method":"tools/call","params":{"name":"canvas_edit","arguments":{
                "boardId":first["boardId"],"sessionId":first["sessionId"],"baseRevision":first["revision"],
                "operationId":"mcp-edit","operations":[{"op":"node","id":"mcp-only","x":3200,"y":0,"label":"MCP"}]}}},
            {"id":4,"method":"tools/call","params":{"name":"canvas_read","arguments":{
                "boardId":first["boardId"],"sessionId":first["sessionId"],"detail":"status"}}}]
        lines = "".join(json.dumps({"jsonrpc":"2.0"} | r)+"\n" for r in requests)
        result = subprocess.run([cli,"mcp","--stdio"],input=lines.encode(),env=env,capture_output=True,
                                creationflags=subprocess.CREATE_NO_WINDOW,timeout=40,check=True)
        messages = [json.loads(line) for line in result.stdout.splitlines()]
        assert messages[-1]["id"] == 5, messages
        replies = {m["id"]:m["result"] for m in messages}
        assert replies[5]["structuredContent"]["event"] == "timeout"
        first["revision"] = replies[6]["structuredContent"]["appliedRevision"]
        assert {t["name"] for t in replies[2]["tools"]} == set(tools)
        assert len(replies[3]["structuredContent"]["boards"]) == 2
        state = replies[4]["structuredContent"]
        assert state["board"]["id"] == first["boardId"]
        print("MCP, minimized window and active board verified. Prototype controls:",state["programmingEnabled"],flush=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            a = pool.submit(wait, first)
            b = pool.submit(wait, second)
            time.sleep(.4)
            assert not a.done() and not b.done()
            e1 = pool.submit(edit, first, "A")
            e2 = pool.submit(edit, second, "B")
            for target, watch, write, label in [(first,a,e1,"A"),(second,b,e2,"B")]:
                saved = write.result()
                event = watch.result()
                assert event["event"] == "changed" and event["revision"] == saved["appliedRevision"], (saved,event)
                assert event["boardId"] == target["boardId"]
                row = call(target,"canvas_read",ids=["shared-id"],detail="full")["objects"][0]
                assert row["object"]["label"] == label
                assert call(target,"canvas_wait",baseRevision=event["revision"],timeoutMs=40)["event"] == "timeout"
                assert run("read",data={"detail":"status"})["board"]["id"] == active
                assert win32gui.IsIconic(handles[0])
        print("Verified separate queues, simultaneous waits, independent receipts and unchanged active board.")
        script = Path(__file__).resolve().parents[1] / "skills/mg-work-progress/scripts/progress.mjs"

        def progress(target, *args, data=None):
            result = subprocess.run(["node", script, cli, *args], creationflags=subprocess.CREATE_NO_WINDOW,
                env=env | {"MG_PROGRESS_KEY":"qa-routing","MG_PROGRESS_SESSION":target["sessionId"]},
                input=json.dumps(data).encode(), capture_output=True, timeout=42)
            assert result.returncode == 0, (args, result.stderr.decode())
            return json.loads(result.stdout)

        def question(target):
            board_id = target["boardId"]
            status = progress(target, "status", board_id)
            return progress(target, board_id, status["stamp"], "-", data={
                "title":"测试", "now":"核对文件数量", "rows":[["打包","待确认","选择文件数量"]],
                "decision":{"task":"打包","question":"两页存成几个文件？","context":"排版已确认。","next":"只做演练。"},
                "choice":["合并","拆分"], "impacts":["一份","两份"]})

        def click(target, key, **fields):
            revision = call(target,"canvas_read",detail="status")["revision"]
            call(target,"canvas_edit",baseRevision=revision,operationId=uuid.uuid4().hex,
                 operations=[{"op":"triggerInteraction","id":"progress.qa-routing."+key,**fields}])

        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            panels = list(pool.map(question, [first, second]))
            waits = [pool.submit(progress, target, "wait", target["boardId"], panel["choice"]["ticket"],"20")
                     for target,panel in zip([first,second],panels)]
            time.sleep(.8)
            click(first, "pick", input="合并")
            click(second, "pick", input="拆分")
            for pending in waits:
                if pending.done():
                    raise AssertionError(("Listener stopped before confirmation", pending.result()))
            click(second,"submit")
            assert waits[1].result()["confirmed"] == "拆分"
            assert not waits[0].done()
            click(first,"submit")
            assert waits[0].result()["confirmed"] == "合并"
        assert win32gui.IsIconic(handles[0]) and run("read",data={"detail":"status"})["board"]["id"] == active
        print("Two live progress listeners ignored drafts and received only their own confirmations.")
    finally:
        for process in reversed(processes):
            if win32event.WaitForSingleObject(process, 0) == win32event.WAIT_TIMEOUT:
                win32process.TerminateProcess(process, 0)
                win32event.WaitForSingleObject(process, 5000)
            process.Close()
        user.CloseDesktop(C.c_void_p(desktop))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--folder", type=Path, required=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        verify(parser.parse_args().folder.resolve(), Path(folder))
