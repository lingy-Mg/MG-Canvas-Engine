"""Read the board manifest separately from its media. Uses only the standard library."""

from base64 import b64decode
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from time import time_ns
from urllib.parse import quote
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile
from zlib import error as ZlibError


PROJECT_LIMIT = 288 * 1024 * 1024
MANIFEST_LIMIT = 72 * 1024 * 1024
STORED_ASSET_LIMIT = 192 * 1024 * 1024
# Non-interactive imports keep their original per-batch budget.
ASSET_LIMIT = 48 * 1024 * 1024
ENTRY_LIMIT = 16_384
HISTORY = ("history/0.json", "history/1.json", "history/2.json")


@contextmanager
def open_package(path):
    with path.open("rb") as stream:
        if os.fstat(stream.fileno()).st_size > PROJECT_LIMIT:
            raise ValueError("Project exceeds 288 MiB.")
        signature = stream.read(4)
        stream.seek(0)
        if signature != b"PK\x03\x04":
            package = json.loads(stream.read().decode("utf-8-sig"))
            if (package.get("format") != "mg-canvas.project" or type(package.get("version")) is not int
                    or package["version"] not in (1, 3)):
                raise ValueError("Expected an MG Canvas JSON v1/v3 project.")
            yield package, None
            return
        with ZipFile(stream) as archive:
            entries = archive.infolist()
            if (len(entries) > ENTRY_LIMIT or len(entries) != len(set(archive.namelist()))
                    or any(e.orig_filename != e.filename or e.flag_bits & 1 for e in entries)):
                raise BadZipFile("Duplicate, malformed or encrypted archive entries.")
            package = _current(archive)
            assets = _asset_paths(package)
            expected = {"board.json", *assets.values()}
            if "historyCount" in package:
                count, extra = package["historyCount"], package.get("historyAssets")
                if (type(count) is not int or not 1 <= count <= 3
                        or type(extra) is not int or not 0 <= extra <= ENTRY_LIMIT):
                    raise BadZipFile("Invalid history limits.")
                expected.update(HISTORY[:count])
                expected.update(f"history/assets/{i}.bin" for i in range(extra))
            if set(archive.namelist()) != expected:
                raise BadZipFile("Archive entries do not match the manifest.")
            # Keep outlines and single-resource extraction lazy, including historical media.
            if sum(archive.getinfo(name).file_size for name in assets.values()) > STORED_ASSET_LIMIT:
                raise ValueError("Combined resources exceed 192 MiB.")
            if (any(e.file_size > PROJECT_LIMIT for e in entries)
                    or sum(e.file_size for e in entries if e.filename.endswith(".bin")) > PROJECT_LIMIT):
                raise ValueError("Archive resource budget exceeded.")
            yield package, archive


def _manifest(archive, name):
    entry = archive.getinfo(name)
    if entry.file_size > MANIFEST_LIMIT:
        raise ValueError("Board manifest exceeds 72 MiB.")
    package = json.loads(archive.read(entry).decode("utf-8"))
    if (not isinstance(package, dict) or package.get("format") != "mg-canvas.archive"
            or type(package.get("version")) is not int or package["version"] != 1):
        raise ValueError("Unsupported MG Canvas archive.")
    return package


def _current(archive):
    try:
        return _manifest(archive, "board.json")
    except (BadZipFile, ZlibError, UnicodeError, ValueError, EOFError):
        if HISTORY[0] not in archive.namelist():
            raise
        return _manifest(archive, HISTORY[0])


def _asset_paths(package):
    assets = package["document"]["assets"]
    if (not isinstance(assets, dict) or "assetEntries" in package
            or any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", key) for key in assets)):
        raise BadZipFile("Invalid archive asset directory.")
    return {key: asset_entry(key) for key in assets}


def asset_entry(key):
    return "assets/" + quote(key, safe="") + ".bin"


def export_asset(output, package, archive, key):
    if archive is not None:
        data = archive.read(asset_entry(key))
    elif package["version"] == 1:
        data = b64decode(package["assets"][key], validate=True)
    else:
        match = next((item for item in package.get("assets", []) if item["id"] == key), None)
        if match is None:
            raise ValueError("Unknown asset: " + key)
        data = b64decode(match["base64"], validate=True)
    with new_output(output) as staged:
        staged.write_bytes(data)
    return len(data)


@contextmanager
def new_output(output):
    with TemporaryDirectory(dir=output.parent) as folder:
        staged = Path(folder) / ("content" + output.suffix)
        yield staged
        if os.name == "nt":
            os.rename(staged, output)  # On Windows rename fails if the destination exists.
        else:
            os.link(staged, output)


def _encode(package):
    manifest = json.dumps(package, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    encoded = manifest.encode("utf-8", errors="backslashreplace")
    limit = MANIFEST_LIMIT if package.get("format") == "mg-canvas.archive" else PROJECT_LIMIT
    if len(encoded) > limit:
        raise ValueError(f"Project content exceeds {limit // 1024 // 1024} MiB.")
    return encoded


def _copy_plan(package, archive):
    # This helper edits the document only. Assets stay in the source ZIP.
    prior = _current(archive)
    if (package["document"]["id"] != prior["document"]["id"]
            or package["document"]["assets"] != prior["document"]["assets"]):
        raise ValueError("A document-only copy must keep the board and original assets.")
    current = package.copy()
    sources = {name: name for name in _asset_paths(current).values()}
    older = []
    if prior != current:
        current["savedAt"] = time_ns() // 1_000_000
        older.append({**prior, "assetEntries": {}})
    for index in range(1, prior.get("historyCount", 1)):
        if len(older) >= 2:
            break
        older.append(_manifest(archive, HISTORY[index]))

    # Compact the paths so the retired generation leaves no orphaned files.
    remapped = {}
    for version in older:
        paths = version.pop("assetEntries", None)
        assets = _asset_paths(version)
        if (version["document"]["id"] != current["document"]["id"] or not isinstance(paths, dict)
                or set(paths) - assets.keys()):
            raise BadZipFile("Invalid historical asset references.")
        total = 0
        links = {}
        for key, default in assets.items():
            name = paths.get(key, default)
            if not isinstance(name, str):
                raise BadZipFile("Invalid historical resource.")
            if name.startswith("history/assets/"):
                target = remapped.setdefault(name, f"history/assets/{len(remapped)}.bin")
                sources[target] = name
            elif name in sources and name.startswith("assets/"):
                target = name
            else:
                raise BadZipFile("Unknown historical resource.")
            total += archive.getinfo(name).file_size
            if total > STORED_ASSET_LIMIT:
                raise ValueError("Historical resources exceed 192 MiB.")
            if target != default:
                links[key] = target
        for key in ("historyCount", "historyAssets", "historyWarning"):
            version.pop(key, None)
        version["assetEntries"] = links
    current.update(historyCount=1 + len(older), historyAssets=len(remapped))
    return sources, older, current


def write_new_copy(output, package, archive):
    # Publish only after every entry has been copied and its CRC checked by ZipFile.
    with new_output(output) as staged:
        if archive is None:
            staged.write_bytes(_encode(package))
        else:
            sources, older, current = _copy_plan(package, archive)
            if len(sources) + len(older) + 2 > ENTRY_LIMIT:
                raise ValueError("Too many ZIP entries.")
            with ZipFile(staged, "w") as dest:
                for name, original in sources.items():
                    with archive.open(original) as src, dest.open(name, "w") as target:
                        copyfileobj(src, target)
                for index, version in enumerate(older, 1):
                    dest.writestr(HISTORY[index], _encode(version), compress_type=ZIP_DEFLATED)
                encoded = _encode(current)
                dest.writestr(HISTORY[0], encoded, compress_type=ZIP_DEFLATED)
                dest.writestr("board.json", encoded, compress_type=ZIP_DEFLATED)
            with ZipFile(staged) as check:
                if check.testzip() is not None:
                    raise BadZipFile("Copy did not pass ZIP integrity checks.")
        size = staged.stat().st_size
        if size > PROJECT_LIMIT:
            raise ValueError("Output exceeds 288 MiB.")
    return size
