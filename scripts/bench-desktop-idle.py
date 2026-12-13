"""Compare two release builds on Windows without opening the Share panel."""

import argparse
import ctypes
from ctypes import wintypes
import json
from math import ceil
import os
from pathlib import Path
from runpy import run_path
from statistics import median
import subprocess
import tempfile
import time
import uuid

from playwright.sync_api import expect, sync_playwright
from project_test_utils import project_payload


RECOVERY = run_path(str(Path(__file__).with_name("check-desktop-recovery.py")))
DESKTOP = run_path(str(Path(__file__).with_name("check-desktop-sharing.py")))
windows = RECOVERY["workbench_windows"]
user = ctypes.windll.user32
user.IsWindowVisible.argtypes = [wintypes.HWND]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]


def close(processes):
    for process in reversed(processes):
        if process.poll() is None:
            for handle in windows(process.pid):
                user.PostMessageW(handle, 0x0010, 0, 0)
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=5)


def startup(gui, work, profile, projects):
    # Exclude the debugging server and DevTools attachment from both launch timings.
    env = os.environ | {"MGCANVAS_INSTANCE": "bench-" + str(uuid.uuid4()),
                        "TEMP": str(work), "TMP": str(work), "WEBVIEW2_USER_DATA_FOLDER": str(profile)}
    env.pop("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", None)
    processes, samples, visible = [], {}, set()
    try:
        for mode, project in zip(("launch", "newWindow"), projects):
            start = time.perf_counter()
            processes.append(subprocess.Popen([gui, project], cwd=work, env=env))
            while time.perf_counter() - start < 20:
                shown = {h for h in windows(processes[0].pid) if user.IsWindowVisible(h)}
                if shown - visible:
                    ctypes.windll.dwmapi.DwmFlush()
                    samples[mode] = round((time.perf_counter() - start) * 1000, 2)
                    visible = shown
                    break
                time.sleep(.002)
            else:
                raise AssertionError(f"{mode} timed out for {gui}")
            time.sleep(.15)
        return samples
    finally:
        close(processes)


def first_paint(pw, gui, work, profile):
    # No file argument. Read the WebView paint timestamp, not when Playwright attached.
    processes = []
    try:
        start = time.time_ns() / 1_000_000
        page, _ = DESKTOP["launch"](pw, gui, work, processes, profile)
        painted = RECOVERY["wait_for"](lambda: page.evaluate("""() => {
            const entry=performance.getEntriesByName("first-contentful-paint")[0];
            return entry && performance.timeOrigin + entry.startTime;
        }"""))
        assert painted > start
        return round(painted - start, 2)
    finally:
        close(processes)


def fixture(name):
    payload = project_payload(DESKTOP["FIXTURE"].read_bytes())
    payload["title"] = name
    doc = payload["document"]
    doc["id"] = "bench-" + name
    for index in range(len(doc["order"]), 1000):
        key = f"shape-{index}"
        doc["objects"][key] = {**doc["objects"]["flow-submit"], "id": key,
                               "at": {"x": index % 30 * 160, "y": index // 30 * 80}}
        doc["order"].append(key)
    return json.dumps(payload, ensure_ascii=False).encode()


MEASURE = """async ([label,auto]) => {
    const call=async (tool,args)=>{
        const result=(await mgCanvasTools.callTool(tool,args)).structuredContent;
        if(!result.ok)throw Error(JSON.stringify(result));
        return result;
    };
    const before=await call("canvas_read",{ids:["flow-submit"]});
    const start=performance.now();
    await call("canvas_edit",{baseRevision:before.revision,operationId:crypto.randomUUID(),
        operations:[{op:"update",id:"flow-submit",fields:{label}}]});
    const edit=performance.now()-start;
    const status=document.querySelector("#status");
    const wait=prefix=>new Promise((resolve,reject)=>{
        const observer=new MutationObserver(check);
        const timeout=setTimeout(()=>{observer.disconnect();reject(Error(status.textContent))},15000);
        function check(){
            if(!status.textContent.startsWith(prefix))return;
            observer.disconnect();
            clearTimeout(timeout);
            resolve(performance.now());
        }
        observer.observe(status,{subtree:true,childList:true,characterData:true});
        check();
    });
    if(auto)return {recovery:(await wait("已自动保存恢复文件"))-start};
    await new Promise(requestAnimationFrame);
    if(status.textContent.startsWith("已保存到工程文件"))throw Error("Missing unsaved state");
    const save=document.querySelector('.desktop-toolbar-tools [data-workbench-command="save"]');
    if(save.disabled)throw Error("Save disabled");
    const clicked=performance.now();
    save.click();
    return {edit,save:(await wait("已保存到工程文件"))-clicked};
}"""


def writes(pw, gui, work, name, project, count):
    processes = []
    print("Opening", project.name, flush=True)
    try:
        page, _ = DESKTOP["launch"](pw, gui, work, processes, name, project)
        expect(page.locator("#project-title")).to_have_text(project.stem, timeout=15000)
        expect(page.locator("#status")).to_contain_text("已保存到工程文件")
        DESKTOP["synced"]([page], "提交预约")
        for index in range(-2, count):
            label = f"编辑 {index:04d}"
            auto = index == -2
            times = page.evaluate(MEASURE, [label, auto])
            if auto:
                saved = RECOVERY["read_checkpoint"](project.with_suffix(".mgcanvas-recovery"))[2]
            else:
                saved = project_payload(project.read_bytes())
            assert saved["document"]["objects"]["flow-submit"]["label"] == label
            assert len(saved["document"]["order"]) == 1000
            if index != -1:  # First manual save warms up the writer.
                yield {k: round(v, 2) for k, v in times.items()}
        assert not page.evaluate("""() => performance.getEntriesByType("resource")
            .some(e=>e.name.endsWith("/sharing.js")||e.name.endsWith("/share.css"))""")
    finally:
        close(processes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--gui", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=10)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("--samples must be positive")
    builds = {"baseline": args.baseline.resolve(strict=True), "candidate": args.gui.resolve(strict=True)}
    results = {key: {} for key in builds}

    def collect(key, values):
        for metric, elapsed in values.items():
            results[key].setdefault(metric, []).append(elapsed)

    with tempfile.TemporaryDirectory(prefix="mgcanvas-bench-", ignore_cleanup_errors=True) as tmp:
        work = Path(tmp)
        projects = [work / f"画板{i}.mgcanvas" for i in range(2)]
        for project in projects:
            project.write_bytes(DESKTOP["FIXTURE"].read_bytes())
        for i in range(args.samples + 1):
            for key in list(builds)[::1 if i % 2 == 0 else -1]:
                times = startup(builds[key], work, work / key, projects)
                print(i, key, times, flush=True)
                if i:
                    collect(key, times)
        with sync_playwright() as pw:
            for i in range(args.samples + 1):
                for key in list(builds)[::1 if i % 2 == 0 else -1]:
                    paint = first_paint(pw, builds[key], work, key + "-blank")
                    print(i, key, "firstPaint", paint, flush=True)
                    if i:
                        collect(key, {"firstPaint": paint})
            for i in range(4):
                for key in list(builds)[::1 if i % 2 == 0 else -1]:
                    project = work / f"{key}-{i}.mgcanvas"
                    project.write_bytes(fixture(project.stem))
                    for times in writes(pw, builds[key], work, project.stem, project, args.samples):
                        collect(key, times)
    summary = {key: {metric: {"n": len(a), "median": round(median(a), 2),
                              "p90": sorted(a)[ceil(.9 * len(a))-1]} for metric, a in group.items()}
               for key, group in results.items()}
    print(json.dumps(summary, indent=2))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"milliseconds": summary, "samples": results}, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
