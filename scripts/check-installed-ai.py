"""Run the documented offline AI workflow against an installed Windows build."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def check(install: Path, evidence: Path):
    tool = install / "ai-tools" / "mgcanvas.py"
    cli = install / "mgcanvas.exe"
    expected_modules = ["mgcanvas.py", "read-board.py", "project_file.py"]
    for module in expected_modules:
        assert (tool.parent / module).is_file(), f"Missing installed AI tool: {module}"

    evidence.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    for name in ("MGCANVAS_CLI", "MGCANVAS_REPO"):
        env.pop(name, None)

    def run(*args):
        result = subprocess.run(
            [sys.executable, "-B", "-X", "utf8", str(tool), *map(str, args)],
            cwd=evidence, env=env, capture_output=True, encoding="utf-8", timeout=160,
        )
        assert result.returncode == 0, (args, result.returncode, result.stdout, result.stderr)
        return result.stdout

    capabilities = json.loads(run("tools"))
    assert {"mindmap", "flowchart", "topic", "addImageFile"}.issubset(capabilities["operations"])
    assert capabilities["pngRegion"] == "native"

    markdown = evidence / "上线 提纲.md"
    markdown.write_text("# 发布准备\n\n- 安装技能\n  - 试读画板\n", encoding="utf-8")
    board = evidence / "上线 计划.mgcanvas"
    json.loads(run("new", board, "--map-id", "release-plan", "--markdown", markdown))
    branch = run("read", board, "--map", "release-plan", "--branch", "安装技能")
    assert "# 安装技能" in branch and "试读画板" in branch, branch

    result = json.loads(run("inspect", board, "--query", "试读画板"))
    topic = next(item for item in result["entries"] if item["kind"] == "topic" and item["text"] == "试读画板")
    operations = evidence / "改图 操作.json"
    operations.write_text(json.dumps([{
        "op": "topic", "id": topic["id"], "topicId": topic["topicId"],
        "fields": {"text": "核对试读结果", "note": "验收要求：重开画板并核对分支。"},
    }], ensure_ascii=False), encoding="utf-8")
    edit = json.loads(run("apply", board, "--rev", result["revision"], "--ops", operations))
    assert edit["revision"] != result["revision"]
    assert "核对试读结果" in run("read", board, "--map", "release-plan", "--branch", "安装技能")
    assert "重开画板并核对分支" in run("read", board, "--notes", "--query", "验收要求", "--full")

    checked = json.loads(run("verify", board))
    assert checked["ok"] and Path(checked["validator"]).resolve() == cli.resolve(), checked
    assert "elementNotes" in {item["feature"] for item in checked["requirements"]["features"]}

    mermaid = evidence / "审批 流程.mmd"
    mermaid.write_text("flowchart LR\nA[提交预约] --> B[人工审批]\n", encoding="utf-8")
    flow = evidence / "审批 流程.mgcanvas"
    json.loads(run("new", flow, "--mermaid", mermaid))
    assert "人工审批" in run("read", flow)
    assert json.loads(run("verify", flow))["ok"]

    png = evidence / "审批 流程.png"
    rendered = json.loads(run("png", flow, "--out", png))
    data = png.read_bytes()
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    assert rendered["sha256"] == hashlib.sha256(data).hexdigest()
    assert rendered["width"] > 0 and rendered["height"] > 0
    print("Verified installed AI scripts, Markdown and Mermaid import, branch edits, notes, validation, and PNG.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install-dir", required=True, type=Path)
    parser.add_argument("--evidence", required=True, type=Path)
    args = parser.parse_args()
    check(args.install_dir.resolve(strict=True), args.evidence.resolve())
