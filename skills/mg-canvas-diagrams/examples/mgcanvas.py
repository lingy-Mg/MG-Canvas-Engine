"""Read, create, edit, verify and render Map It Out boards."""

import argparse
import csv
from base64 import b64encode
from functools import cache
import hashlib
from importlib.util import find_spec
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import uuid

# Imports in a signed Mac app must not create __pycache__ inside Resources.
if sys.platform == "darwin" and Path(__file__).resolve().parent.parent.name == "Resources":
    sys.dont_write_bytecode = True

from project_file import ASSET_LIMIT, new_output


HERE = Path(__file__).resolve().parent
IMAGE_LIMIT = 8 * 1024 * 1024
NATIVE_BATCH_LIMIT = 1024 * 1024
FILE_IMAGE_FIELDS = ["assetId", "path", "value"]


def desktop_cli_candidates():
    companion = HERE.parent / "mgcanvas.exe"
    if companion.is_file():
        yield str(companion)
    if sys.platform == "win32":
        import winreg
        for name in ("图个明白 · Map It Out", "MG Canvas"):
            try:
                key_path = rf"Software\Microsoft\Windows\CurrentVersion\Uninstall\{name}"
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
                    folder = winreg.QueryValueEx(key, "InstallLocation")[0].strip('"')
                if (path := Path(folder) / "mgcanvas.exe").is_file():
                    yield str(path)
            except OSError:
                continue
        # Sandboxed callers can have a redirected LOCALAPPDATA.
        roots = [Path.home() / "AppData" / "Local"]
        if root := os.environ.get("LOCALAPPDATA"):
            roots.insert(0, Path(root))
        for root in dict.fromkeys(roots):
            for name in ("图个明白 · Map It Out", "MG Canvas"):
                if (path := root / name / "mgcanvas.exe").is_file():
                    yield str(path)
    if found := shutil.which("mgcanvas.exe"):
        bundled = HERE.parent / "bin" / "mgcanvas.exe"
        if Path(found).resolve() != bundled.resolve():
            yield found


def installed_cli():
    companion = HERE.parent / "mgcanvas.exe"
    if companion.is_file():
        return str(companion)
    bundled = HERE.parent / "bin" / "mgcanvas.exe"
    if bundled.is_file() and supports_files(bundled):
        if "--region " not in png_usage(bundled):
            for candidate in desktop_cli_candidates():
                if supports_files(candidate) and "--region " in png_usage(candidate):
                    return candidate
        return str(bundled)
    candidates = desktop_cli_candidates()
    if bundled.is_file():
        return next((path for path in dict.fromkeys(candidates) if supports_files(path)), str(bundled))
    return next(candidates, None)


def json_bytes(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def invoke(command, data=None, *, error_fields=None):
    result = subprocess.run([str(arg) for arg in command], input=None if data is None else json_bytes(data),
                            capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        report = json.loads(result.stdout)
    except ValueError:
        raise ValueError(result.stderr.decode("utf-8", errors="replace").strip() or "Software returned no JSON reply.")
    if result.returncode or not report.get("ok"):
        if error_fields:
            report.update(error_fields)
        print(json.dumps(report, ensure_ascii=False), file=sys.stderr)
        raise SystemExit(result.returncode or 1)
    return report


def bundled_engine():
    script = HERE / "scripts" / "ai" / "mgcanvas.mjs"
    if sys.platform == "darwin" and script.is_file():
        node = shutil.which("node")
        if not node:
            raise ValueError("Install Node.js 24 to use the Mac app's file tools.")
        return [node, str(script)]
    return None


def source_cli(repo):
    if not repo and (bundled := bundled_engine()):
        return bundled
    roots = [Path(repo)] if repo else [*HERE.parents, Path.cwd(), *Path.cwd().parents]
    for root in roots:
        script = root / "scripts" / "mgcanvas.mjs"
        if script.is_file() and (root / "package.json").is_file() and shutil.which("node"):
            return ["node", str(script)]
    return None


@cache
def cli_usage(cli):
    return invoke([cli, "--help"]).get("usage", [])


def supports_files(cli):
    return any("apply --file" in line for line in cli_usage(str(cli)))


def png_usage(cli):
    return next((line for line in cli_usage(str(cli)) if line.startswith("mgcanvas png ")), "")


def region_mode(cli):
    if not cli:
        return None
    png = png_usage(cli)
    if "--region " in png:
        return "native"
    return "crop" if png and find_spec("PIL") else None


def file_engine(cli, repo):
    if repo:
        engine = source_cli(repo)
        if not engine:
            raise ValueError("--repo must contain scripts/mgcanvas.mjs and Node must be available.")
        return engine, False
    if cli and supports_files(cli):
        return [cli], True
    if engine := source_cli(repo):
        return engine, False
    raise ValueError("File editing requires a desktop CLI with 'apply --file', or --repo pointing to the software source with Node dependencies installed.")


def preferred_source():
    # An optional, machine-local choice for a copied skill. Never take this path from a board or cwd.
    config = HERE.parent / "local-repo.txt"
    if not config.is_file() or (HERE.parent / "mgcanvas.exe").is_file():
        return None
    root = Path(config.read_text(encoding="utf-8-sig").strip())
    if not root.is_absolute() or not (root / "scripts" / "mgcanvas.mjs").is_file():
        raise ValueError(f"Update {config} with an absolute source directory, or use --cli or --repo.")
    return str(root)


def verify_file(engine, path, desktop_cli):
    args = ["verify", "--file", path]
    validator = str(engine[-1])
    report = invoke([*engine, *args], error_fields={"validator": validator})
    if desktop_cli and (len(engine) != 1 or Path(validator).resolve() != Path(desktop_cli).resolve()):
        invoke([desktop_cli, *args], error_fields={"validator": desktop_cli, "desktopCli": desktop_cli,
               "verifiedBy": validator, "desktopCompatible": False,
               "hint": "磁盘后端已校验通过，当前安装版未通过。请核对目标构建和字段支持，保留原工程。"})
    return {**report, "validator": validator, "desktopCli": desktop_cli}


def renderer_for(path, cli, explicit, repo):
    with path.open("rb") as project:
        archived = project.read(4) == b"PK\x03\x04"
    if archived and not explicit and (not cli or not supports_files(cli)):
        engine = source_cli(repo)
        if engine:
            target = Path(engine[-1]).parents[1] / "src-tauri" / "target"
            for folder in ("x86_64-pc-windows-msvc/release", "debug"):
                candidate = target / folder / "mgcanvas.exe"
                if candidate.is_file() and supports_files(candidate):
                    return str(candidate)
    if not cli:
        raise ValueError("Set --cli or MGCANVAS_CLI to the desktop software's mgcanvas.exe for PNG rendering.")
    return cli


def markdown_text(path):
    return sys.stdin.read() if path == "-" else Path(path).read_text(encoding="utf-8-sig")


def capabilities(engine, native):
    return invoke([*engine, "disk-tools" if native else "capabilities"])


def operation_catalog(engine, native):
    return capabilities(engine, native)["operations"]


def load_operations(path):
    operations = json.loads(markdown_text(path))
    if not isinstance(operations, list) or not 1 <= len(operations) <= 1000:
        raise ValueError("--ops expects a JSON array of 1–1000 operations")
    # Local-only shortcut. Never expose a path reader to the workbench or MCP.
    for index, op in enumerate(operations):
        if not isinstance(op, dict) or op.get("op") != "tableFile":
            continue
        prefix = f"operations[{index}].tableFile"
        if not isinstance(op.get("path"), str) or "cells" in op:
            raise ValueError(f"{prefix}: supply path instead of cells")
        source = Path(op.pop("path"))
        suffix = source.suffix.lower()
        if suffix not in (".csv", ".tsv") or not source.is_file():
            raise ValueError(f"{prefix}: expected a local CSV or TSV file")
        if source.stat().st_size > 8 * 1024 * 1024:
            raise ValueError(f"{prefix}: source exceeds 8 MiB")
        rows = []
        with source.open(encoding="utf-8-sig", newline="") as stream:
            try:
                for row in csv.reader(stream, delimiter="," if suffix == ".csv" else "\t", strict=True):
                    if not row or rows and len(row) != len(rows[0]):
                        raise ValueError(f"{prefix}: inconsistent column count at row {len(rows) + 1}")
                    if len(rows) >= 256 or len(row) > 256 or (len(rows) + 1) * len(row) > 10000:
                        raise ValueError(f"{prefix}: split the table (256 per axis, 10000 cells)")
                    rows.append(row)
            except csv.Error as error:
                raise ValueError(f"{prefix}: {error}") from error
        if not rows:
            raise ValueError(f"{prefix}: empty table")
        op.update(op="table", cells=rows)
    return operations


def apply_operations(engine, native, path, revision, operations):
    batch, image_import = image_batch(engine, native,
        {"baseRevision":revision, "operationId":str(uuid.uuid4()), "operations":operations})
    report = invoke([*engine, "apply", "--file", path, "--batch", "-"], batch)
    if image_import:
        report["imageImport"] = image_import
    return report


def image_batch(engine, native, batch):
    operations = batch["operations"]
    files = [(index, op) for index, op in enumerate(operations) if isinstance(op, dict) and op.get("op") == "addImageFile"]
    if not files:
        return batch, None
    catalog = operation_catalog(engine, native)
    if "addImageFile" in catalog:
        return batch, "path"
    if "addImage" not in catalog:
        raise ValueError("当前后端不支持导入图片。")
    operations = list(operations)
    translated = {**batch, "operations": operations}
    remaining = ASSET_LIMIT
    for index, op in files:
        field = f"operations[{index}].path"
        path = op.get("path")
        if not isinstance(path, str) or not path or op.keys() != {"op", *FILE_IMAGE_FIELDS}:
            raise ValueError(f"{field}：addImageFile 需要 assetId、path 和 value。")
        source = Path(path)
        if not source.is_file():
            raise ValueError(f"{field}：未找到本地图片 {path}")
        limit = min(remaining, IMAGE_LIMIT, NATIVE_BATCH_LIMIT * 3 // 4 if native else IMAGE_LIMIT)
        with source.open("rb") as stream:
            contents = stream.read(limit + 1)
        if len(contents) > limit:
            raise ValueError(f"{field}：图片超出此后端的导入上限。可指定支持 addImageFile 的 CLI，或缩小图片后重试。")
        remaining -= len(contents)
        operations[index] = {"op": "addImage", "assetId": op["assetId"], "value": op["value"],
                             "base64": b64encode(contents).decode("ascii")}
        if native and len(json_bytes(translated)) > NATIVE_BATCH_LIMIT:
            raise ValueError("旧 CLI 的 Base64 批次超过 1 MiB。请按回执修订分批，或指定支持 addImageFile 的 CLI。")
    return translated, "base64"


def read_region(value):
    try:
        x, y, width, height = (float(part) for part in value.split(","))
    except ValueError:
        raise ValueError("--region 需要四个数值 X,Y,WIDTH,HEIGHT。") from None
    if not all(map(math.isfinite, (x, y, x + width, y + height))) or x + width <= x or y + height <= y:
        raise ValueError("--region 需要有限坐标和正的宽高。")
    return x, y, width, height


def crop_legacy_png(cli, board, output, region, scale):
    from PIL import Image

    x, y, width, height = region
    with TemporaryDirectory(prefix="mgcanvas-crop-") as directory:
        whole = Path(directory) / "board.png"
        command = [cli, "png", "--file", board, "--out", whole]
        if scale:
            command.extend(["--scale", scale])
        frame = invoke(command)
        actual = frame["scale"]
        pixels_w, pixels_h = width * actual, height * actual
        if max(pixels_w, pixels_h) > 4096 or math.ceil(pixels_w) * math.ceil(pixels_h) > 8388608:
            raise ValueError("区域 PNG 超出像素上限，请缩小区域或倍率。")
        w, h = max(1, math.ceil(pixels_w)), max(1, math.ceil(pixels_h))
        left, top = x * actual + frame["offset"]["x"], y * actual + frame["offset"]["y"]
        if not math.isfinite(left) or not math.isfinite(top):
            raise ValueError("区域 PNG 的坐标超出此倍率的范围。")
        background = frame["background"]
        with Image.open(whole) as image, new_output(output) as staged:
            crop = image.convert("RGBA").transform((w, h), Image.Transform.AFFINE, (1, 0, left, 0, 1, top),
                                                    resample=Image.Resampling.BILINEAR, fillcolor=background)
            crop.save(staged, format="PNG")
            data = staged.read_bytes()
    return {"ok": True, "scope": {"kind": "region"}, "regionRender": "crop", "width": w, "height": h,
            "scale": actual, "offset": {"x": -x * actual, "y": -y * actual}, "background": background,
            "bounds": {"min": {"x": x, "y": y}, "max": {"x": x + width, "y": y + height}},
            "path": str(output.resolve()), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", default=os.environ.get("MGCANVAS_CLI"), help="Path to the software's mgcanvas.exe")
    parser.add_argument("--repo", default=os.environ.get("MGCANVAS_REPO"), help="Software source directory for the Node file CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    tools = sub.add_parser("tools", help="Discover available disk edit operations")
    search = tools.add_mutually_exclusive_group()
    search.add_argument("--op", help="Show fields for one operation")
    search.add_argument("--script", metavar="NAME", help="Look up script signatures by index, family or exact name")
    read = sub.add_parser("read", add_help=False, help="Board directory, topic tree, calendar, notes, tables, programs, layers or media")
    read.add_argument("options", nargs=argparse.REMAINDER)
    new = sub.add_parser("new", help="Create a native project from Markdown, Mermaid or a batch of operations")
    new.add_argument("file", type=Path)
    content = new.add_mutually_exclusive_group()
    content.add_argument("--markdown", help="UTF-8 Markdown path or - for stdin")
    content.add_argument("--mermaid", help="UTF-8 Mermaid flowchart path or - for stdin")
    content.add_argument("--ops", help="Initial JSON operations array, UTF-8 file or - for stdin")
    new.add_argument("--check", action="store_true", help="Create, verify and audit in one request. Return a short report.")
    new.add_argument("--map-id", default="mindmap")
    new.add_argument("--layout", default="right", choices=(
        "left", "right", "balanced", "tree", "logic", "org", "bracket", "grid", "fishbone", "timeline"))
    audit = sub.add_parser("audit", help="Review layout without modifying a saved board")
    audit.add_argument("file", type=Path)
    audit.add_argument("--id", action="append", help="Focus object ID, repeat for multiple targets")
    audit.add_argument("--rev", help="Exact disk revision for subsequent pages")
    audit.add_argument("--gap", type=int, default=12)
    audit.add_argument("--min-font-px", type=float, default=12)
    audit.add_argument("--zoom", type=float, default=1)
    audit.add_argument("--offset", type=int, default=0)
    audit.add_argument("--limit", type=int, default=40)
    inspect = sub.add_parser("inspect", help="Read a revision and editable IDs for a board or branch")
    inspect.add_argument("file", type=Path)
    lookup = inspect.add_mutually_exclusive_group()
    lookup.add_argument("--map")
    lookup.add_argument("--id", help="Read a complete native object")
    lookup.add_argument("--query", help="Search topics, labels, cells and endpoints")
    inspect.add_argument("--kind", help="Filter context rows, e.g. gantt, ganttTask, taskLink, interaction, group, image, attachment, topic, shape or cell. May combine with --query.")
    inspect.add_argument("--branch")
    inspect.add_argument("--offset", type=int, default=0)
    inspect.add_argument("--limit", type=int, default=80)
    inspect.add_argument("--rev", help="Require the revision from a previous page")
    apply = sub.add_parser("apply", help="Submit one atomic batch against a revision from inspect")
    apply.add_argument("file", type=Path)
    apply.add_argument("--rev", required=True)
    apply.add_argument("--ops", required=True, help="JSON operations array, UTF-8 file or - for stdin")
    replay = sub.add_parser("replay", help="Run isolated previewScript trials on a saved board without applying writes")
    replay.add_argument("file", type=Path)
    replay.add_argument("--ops", required=True, help="JSON array of 1–8 previewScript trials, UTF-8 file or - for stdin")
    replay.add_argument("--rev", help="Require a known disk revision")
    verify = sub.add_parser("verify", help="Verify native objects and resources, also with the installed desktop CLI when found")
    verify.add_argument("file", type=Path)
    png = sub.add_parser("png", help="Render a new PNG with the desktop software")
    png.add_argument("file", type=Path)
    png.add_argument("--out", type=Path, required=True)
    scope = png.add_mutually_exclusive_group()
    scope.add_argument("--id")
    scope.add_argument("--region", help="World rectangle as X,Y,WIDTH,HEIGHT (use --region=… for negative X)")
    scope.add_argument("--frames", help="JSON file or - with owner, times and optional world, columns, events, playing, maxEdge")
    png.add_argument("--scale")
    args, extra = parser.parse_known_args()
    if args.command == "read":
        # Keep the lightweight reader and its existing public command in one implementation.
        if extra and args.options:
            parser.error("Pass the board path immediately after read")
        return subprocess.call([sys.executable, "-B", "-X", "utf8", str(HERE / "read-board.py"), *extra, *args.options])
    if extra:
        parser.error("Unknown arguments: " + " ".join(extra))
    cli = args.cli or installed_cli()
    if args.command == "png" and args.frames is not None:
        if args.scale is not None:
            parser.error("Use maxEdge in --frames instead of --scale")
        frames = json.loads(markdown_text(args.frames))
        if not isinstance(frames, dict) or not {"owner", "times"}.issubset(frames):
            parser.error("--frames expects an object with owner and times")
        repo = args.repo or (None if args.cli else preferred_source())
        if not repo and not args.cli and (not cli or "--frames " not in png_usage(cli)) and not bundled_engine():
            source = source_cli(None)
            if source:
                repo = Path(source[-1]).parents[1]
        engine, native = file_engine(cli, repo)
        if native and "--frames " not in png_usage(cli):
            parser.error("This CLI lacks --frames. Specify a newer --cli or use current source via --repo.")
        report = invoke([*engine, "png", "--file", args.file, "--out", args.out, "--frames", "-"], frames)
    elif args.command == "png" and not cli and not args.repo and (engine := bundled_engine()):
        command = [*engine, "png", "--file", args.file, "--out", args.out]
        if args.region is not None:
            read_region(args.region)
        for flag in ("id", "region", "scale"):
            if value := getattr(args, flag):
                command.extend(["--" + flag, value])
        report = invoke(command)
        if args.region is not None:
            report["regionRender"] = "native"
    elif args.command == "png":
        cli = renderer_for(args.file, cli, args.cli, args.repo)
        region = read_region(args.region) if args.region is not None else None
        mode = region_mode(cli) if region else None
        if region and mode is None:
            raise ValueError("当前 CLI 没有原生区域渲染。可用支持 --region 的 CLI，或使用 Pillow 从整板 PNG 裁切。")
        command = [cli, "png", "--file", args.file, "--out", args.out]
        for flag in ("id", "region", "scale"):
            if value := getattr(args, flag):
                command.extend(["--" + flag, value])
        try:
            if mode == "crop":
                report = crop_legacy_png(cli, args.file, args.out, region, args.scale)
            else:
                report = invoke(command)
                if mode:
                    report["regionRender"] = mode
        except SystemExit:
            with args.file.open("rb") as project:
                if project.read(4) == b"PK\x03\x04" and not supports_files(cli):
                    print("新版 ZIP 工程请使用 0.2.20 或更新的桌面渲染器，可用 --cli 指定其路径。", file=sys.stderr)
            raise
    else:
        repo = args.repo or (None if args.cli else preferred_source())
        engine, native = file_engine(cli, repo)
        if args.command == "tools" and args.script is not None:
            if native:
                catalog = capabilities(engine, native).get("scriptCommands")
                if not catalog:
                    parser.error("This CLI lacks script discovery. Use current source via --repo.")
                if args.script in ("index", ""):
                    selected = {"families": sorted({key.split(".")[0] for key in catalog})}
                else:
                    prefix = args.script.rstrip(".") + "."
                    selected = {k: v for k, v in catalog.items() if k == args.script or k.startswith(prefix)}
                    if not selected:
                        parser.error("Unknown script command. Use --script index.")
                report = {"ok": True, "script": selected}
            else:
                report = invoke([*engine, "capabilities", "--script", args.script])
        elif args.command == "tools":
            info = capabilities(engine, native)
            catalog = info["operations"]
            image_import = "path" if "addImageFile" in catalog else "base64" if "addImage" in catalog else None
            if image_import == "base64":
                catalog = {**catalog, "addImageFile": FILE_IMAGE_FIELDS}
            if "table" in catalog:
                catalog = {**catalog, "tableFile": ["path" if f == "cells" else f for f in catalog["table"]]}
            if args.op and args.op not in catalog:
                parser.error("Unknown operation: " + args.op)
            report = {"operations": {args.op:catalog[args.op]} if args.op else list(catalog),
                      "backend":str(engine[-1]), "imageImport": image_import, "pngRegion": "native" if not cli and not repo and bundled_engine() else region_mode(cli),
                      "attachmentImport":"path" if "addAttachmentFile" in catalog else "base64" if "addAttachment" in catalog else None}
            if not args.op:
                report["audit"] = "audit" in info
                report["newCheck"] = bool(info.get("newWithOperations"))
                report["replay"] = "steps" in catalog.get("previewScript", [])
                report["pngFrames"] = bool(info.get("png", {}).get("frames"))
                report["inspectKinds"] = info.get("read", {}).get("properties", {}).get("kind", {}).get("enum")
            if args.op == "tableFile":
                meta = info.get("operationDetails", {}).get("table", {})
                report["details"] = {"required":["id","x","y","width","path"], "optional":meta.get("optional", []),
                    "limits":"Python helper only. UTF-8 CSV/TSV in the current working directory. All rows are text, including the header. No cells field.",
                    "example":{"op":"tableFile","path":"report.csv","id":"report","x":0,"y":0,"width":800,
                               "headerStyle":{"background":"#17324D","color":"#FFFFFF","fontWeight":700}}}
            elif args.op and args.op in info.get("operationDetails", {}):
                report["details"] = info["operationDetails"][args.op]
        elif args.command == "replay":
            # Reject all non-trials before resolving any asset or table paths.
            ops = json.loads(markdown_text(args.ops))
            if not isinstance(ops, list) or not 1 <= len(ops) <= 8 or any(
                    not isinstance(op, dict) or op.get("op") != "previewScript" for op in ops):
                parser.error("replay requires an array of 1–8 previewScript operations only")
            if native:
                if "steps" not in capabilities(engine, native)["operations"].get("previewScript", []):
                    parser.error("This desktop CLI lacks replay support. Use current source via --repo.")
                rev = args.rev or invoke([*engine, "read", "--file", args.file, "--stdin"],
                                         {"detail": "context", "limit": 1})["revision"]
                # Native apply with preview-only operations produces no output file.
                trial = apply_operations(engine, native, args.file, rev, ops)
                if trial.get("changed") or len(trial.get("results", [])) != len(ops):
                    raise ValueError("Unexpected preview response from desktop CLI")
                fields = ("id", "topicId", "added", "updated", "removed", "writes", "requiresConfirmation", "frames", "plannedWrites", "checkedSteps")
                report = {"ok": True, "source": "disk", "revision": rev, "changed": False, "trialCount": len(ops),
                          "scriptTrials": [{k: r[k] for k in fields if k in r} for r in trial["results"]]}
            else:
                command = [*engine, "replay", "--file", args.file, "--ops", "-"]
                if args.rev is not None:
                    command.extend(["--rev", args.rev])
                report = invoke(command, ops)
        elif args.command == "new":
            if args.file.suffix.lower() != ".mgcanvas":
                parser.error("Expected a .mgcanvas project path")
            ops = None
            if args.markdown:
                ops = [{"op":"mindmap", "id":args.map_id, "x":0, "y":0, "markdown":markdown_text(args.markdown), "layout":args.layout}]
            elif args.mermaid:
                ops = [{"op":"flowchart", "mermaid":markdown_text(args.mermaid)}]
            elif args.ops:
                ops = load_operations(args.ops)
            if args.check and not ops:
                parser.error("--check requires --ops, --markdown or --mermaid")
            with new_output(args.file) as staged:
                if args.check:
                    if native and not any(line.startswith("mgcanvas new ") and "--ops " in line for line in cli_usage(str(engine[0]))):
                        parser.error("This CLI lacks new --ops. Use --repo with current source or create and verify separately.")
                    report = invoke([*engine, "new", "--out", staged, "--ops", "-"], ops)
                else:
                    report = invoke([*engine, "new", "--out", staged])
                    if ops:
                        report = apply_operations(engine, native, staged, report["revision"], ops)
            report["path"] = str(args.file.resolve())
        elif args.command == "audit":
            if "audit" not in capabilities(engine, native):
                parser.error("This backend lacks audit. Use a matching new CLI or --repo with updated source.")
            if native:
                payload = dict(detail="audit", minGap=args.gap, minFontPx=args.min_font_px, zoom=args.zoom,
                               offset=args.offset, limit=args.limit)
                if args.id:
                    payload["ids"] = args.id
                if args.rev is not None:
                    payload["baseRevision"] = args.rev
                report = invoke([*engine, "read", "--file", args.file, "--stdin"], payload)
            else:
                command = [*engine, "audit", "--file", args.file, "--gap", str(args.gap),
                           "--min-font-px", str(args.min_font_px), "--zoom", str(args.zoom),
                           "--offset", str(args.offset), "--limit", str(args.limit)]
                if args.id:
                    if any("," in key for key in args.id):
                        parser.error("Repeat --id, one object ID per flag")
                    command.extend(["--id", ",".join(args.id)])
                if args.rev is not None:
                    command.extend(["--rev", args.rev])
                report = invoke(command)
        elif args.command == "inspect":
            if args.offset < 0 or not 1 <= args.limit <= 100:
                parser.error("--offset must be nonnegative and --limit must be 1–100")
            if args.branch and args.map is None:
                parser.error("--branch requires --map")
            if args.kind and (args.id or args.map):
                parser.error("--kind may be combined with --query, not --id or --map")
            context = {key:getattr(args, key) for key in ("kind","query") if getattr(args, key) is not None}
            options = {key:getattr(args, key) for key in ("map","branch","offset","limit") if getattr(args, key) is not None}
            if native:
                payload = {"detail":"outline","includeIds":True,**options}
                if args.id:
                    payload = {"detail":"full","ids":[args.id]}
                elif context:
                    payload = {"detail":"context",**context,"limit":args.limit,"offset":args.offset}
                if args.rev:
                    payload["baseRevision"] = args.rev
                report = invoke([*engine, "read", "--file", args.file, "--stdin"], payload)
            elif args.id:
                report = invoke([*engine,"inspect","--file",args.file,"--id",args.id])
                report["objects"] = [{"id":args.id,"object":report.pop("data")}]
            else:
                commands = capabilities(engine, native)["commands"]
                if context:
                    if "context" not in commands:
                        raise ValueError("此 Node CLI 不支持上下文搜索。请用 read 查目录和备注，或通过 --cli 指定新版工具。")
                    command = [*engine,"context","--file",args.file,"--limit",args.limit,"--offset",args.offset]
                    for key, value in context.items():
                        command.extend(["--" + key, value])
                    report = invoke(command)
                elif "outline" in commands:
                    command = [*engine, "outline", "--file", args.file, "--ids", "true"]
                    for key, value in options.items():
                        command.extend(["--" + key, str(value)])
                    report = invoke(command)
                else:
                    if args.branch or args.offset or args.limit != 80:
                        raise ValueError("此 Node CLI 不支持分支分页。请用 read 查大纲，或通过 --cli 指定新版工具。")
                    command = [*engine, "inspect", "--file", args.file]
                    if args.map:
                        command.extend(["--map", args.map])
                    report = invoke(command)
            if args.rev and args.rev != report["revision"]:
                print(json.dumps({"ok":False,"code":"STALE","message":"Read the first page again."}), file=sys.stderr)
                return 3
        elif args.command == "apply":
            report = apply_operations(engine, native, args.file, args.rev, load_operations(args.ops))
        else:
            desktop_cli = None if args.cli or args.repo else next(desktop_cli_candidates(), None)
            report = verify_file(engine, args.file, desktop_cli)
    print(json.dumps(report, ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as error:
        sys.exit(str(error))
