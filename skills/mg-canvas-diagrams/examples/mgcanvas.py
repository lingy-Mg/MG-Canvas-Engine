"""Read, create, edit, verify and render Map It Out boards."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

from project_file import new_output


HERE = Path(__file__).resolve().parent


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
        return str(bundled)
    candidates = desktop_cli_candidates()
    if bundled.is_file():
        return next((path for path in dict.fromkeys(candidates) if supports_files(path)), str(bundled))
    return next(candidates, None)


def invoke(command, data=None, *, error_fields=None):
    result = subprocess.run([str(arg) for arg in command], input=None if data is None else json.dumps(data).encode(),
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


def source_cli(repo):
    roots = [Path(repo)] if repo else [*HERE.parents, Path.cwd(), *Path.cwd().parents]
    for root in roots:
        script = root / "scripts" / "mgcanvas.mjs"
        if script.is_file() and (root / "package.json").is_file() and shutil.which("node"):
            return ["node", str(script)]
    return None


def supports_files(cli):
    return any("apply --file" in s for s in invoke([cli, "--help"]).get("usage", []))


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


def verify_file(engine, path, desktop_cli):
    args = ["verify", "--file", path]
    validator = str(engine[-1])
    report = invoke([*engine, *args], error_fields={"validator": validator})
    if desktop_cli and (len(engine) != 1 or Path(validator).resolve() != Path(desktop_cli).resolve()):
        invoke([desktop_cli, *args], error_fields={"validator": desktop_cli, "desktopCli": desktop_cli})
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", default=os.environ.get("MGCANVAS_CLI"), help="Path to the software's mgcanvas.exe")
    parser.add_argument("--repo", default=os.environ.get("MGCANVAS_REPO"), help="Software source directory for the Node file CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    tools = sub.add_parser("tools", help="Discover available disk edit operations")
    tools.add_argument("--op", help="Show fields for one operation")
    read = sub.add_parser("read", add_help=False, help="Board directory, Markdown branch, element notes, or assets")
    read.add_argument("options", nargs=argparse.REMAINDER)
    new = sub.add_parser("new", help="Create a native project, optionally containing a Markdown mind map")
    new.add_argument("file", type=Path)
    content = new.add_mutually_exclusive_group()
    content.add_argument("--markdown", help="UTF-8 Markdown path or - for stdin")
    content.add_argument("--mermaid", help="UTF-8 Mermaid flowchart path or - for stdin")
    new.add_argument("--map-id", default="mindmap")
    new.add_argument("--layout", default="balanced")
    inspect = sub.add_parser("inspect", help="Read a revision and editable IDs for a board or branch")
    inspect.add_argument("file", type=Path)
    lookup = inspect.add_mutually_exclusive_group()
    lookup.add_argument("--map")
    lookup.add_argument("--id", help="Read a complete native object")
    lookup.add_argument("--query", help="Search topics, labels, cells and endpoints")
    inspect.add_argument("--branch")
    inspect.add_argument("--offset", type=int, default=0)
    inspect.add_argument("--limit", type=int, default=80)
    inspect.add_argument("--rev", help="Require the revision from a previous page")
    apply = sub.add_parser("apply", help="Submit one atomic batch against a revision from inspect")
    apply.add_argument("file", type=Path)
    apply.add_argument("--rev", required=True)
    apply.add_argument("--ops", required=True, help="JSON operations array, UTF-8 file or - for stdin")
    verify = sub.add_parser("verify", help="Verify native objects and resources, also with the installed desktop CLI when found")
    verify.add_argument("file", type=Path)
    png = sub.add_parser("png", help="Render a new PNG with the desktop software")
    png.add_argument("file", type=Path)
    png.add_argument("--out", type=Path, required=True)
    png.add_argument("--id")
    png.add_argument("--region", help="World rectangle as X,Y,WIDTH,HEIGHT")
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
    if args.command == "png":
        cli = renderer_for(args.file, cli, args.cli, args.repo)
        command = [cli, "png", "--file", args.file, "--out", args.out]
        for flag in ("id", "region", "scale"):
            if value := getattr(args, flag):
                command.extend(["--" + flag, value])
        try:
            report = invoke(command)
        except SystemExit:
            with args.file.open("rb") as project:
                if project.read(4) == b"PK\x03\x04" and not supports_files(cli):
                    print("新版 ZIP 工程请使用 0.2.20 或更新的桌面渲染器，可用 --cli 指定其路径。", file=sys.stderr)
            raise
    else:
        engine, native = file_engine(cli, args.repo)
        if args.command == "tools":
            catalog = invoke([*engine, "disk-tools" if native else "capabilities"])["operations"]
            if args.op and args.op not in catalog:
                parser.error("Unknown operation: " + args.op)
            report = {"operations": {args.op:catalog[args.op]} if args.op else list(catalog)}
        elif args.command == "new":
            if args.file.suffix.lower() != ".mgcanvas":
                parser.error("Expected a .mgcanvas project path")
            with new_output(args.file) as staged:
                report = invoke([*engine, "new", "--out", staged])
                if args.markdown or args.mermaid:
                    if args.markdown:
                        op = {"op":"mindmap", "id":args.map_id, "x":0, "y":0, "markdown":markdown_text(args.markdown), "layout":args.layout}
                    else:
                        op = {"op":"flowchart", "mermaid":markdown_text(args.mermaid)}
                    report = invoke([*engine, "apply", "--file", staged, "--batch", "-"],
                                    {"baseRevision":report["revision"], "operationId":str(uuid.uuid4()), "operations":[op]})
            report["path"] = str(args.file.resolve())
        elif args.command == "inspect":
            if args.branch and args.map is None:
                parser.error("--branch requires --map")
            options = {key:getattr(args, key) for key in ("map","branch","offset","limit") if getattr(args, key) is not None}
            if native:
                payload = {"detail":"outline","includeIds":True,**options}
                if args.id:
                    payload = {"detail":"full","ids":[args.id]}
                elif args.query is not None:
                    payload = {"detail":"context","query":args.query,"limit":args.limit,"offset":args.offset}
                if args.rev:
                    payload["baseRevision"] = args.rev
                report = invoke([*engine, "read", "--file", args.file, "--stdin"], payload)
            elif args.id:
                report = invoke([*engine,"inspect","--file",args.file,"--id",args.id])
                report["objects"] = [{"id":args.id,"object":report.pop("data")}]
            elif args.query is not None:
                report = invoke([*engine,"context","--file",args.file,"--query",args.query,"--limit",args.limit,"--offset",args.offset])
            else:
                command = [*engine, "outline", "--file", args.file, "--ids", "true"]
                for key, value in options.items():
                    command.extend(["--" + key, str(value)])
                report = invoke(command)
            if args.rev and args.rev != report["revision"]:
                print(json.dumps({"ok":False,"code":"STALE","message":"Read the first page again."}), file=sys.stderr)
                return 3
        elif args.command == "apply":
            ops = json.loads(markdown_text(args.ops))
            if not isinstance(ops, list):
                parser.error("--ops expects a JSON array")
            report = invoke([*engine, "apply", "--file", args.file, "--batch", "-"],
                            {"baseRevision":args.rev, "operationId":str(uuid.uuid4()), "operations":ops})
        else:
            desktop_cli = None if args.cli or args.repo else next(desktop_cli_candidates(), None)
            report = verify_file(engine, args.file, desktop_cli)
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError) as error:
        sys.exit(str(error))
