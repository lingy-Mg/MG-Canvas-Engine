"""Read the board manifest separately from its media. Uses only the standard library."""

from base64 import b64decode
from contextlib import contextmanager
import json
import os
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from urllib.parse import quote
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile


PROJECT_LIMIT = 72 * 1024 * 1024
ASSET_LIMIT = 48 * 1024 * 1024


@contextmanager
def open_package(path):
    with path.open("rb") as stream:
        if os.fstat(stream.fileno()).st_size > PROJECT_LIMIT:
            raise ValueError("Project exceeds 72 MiB.")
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
            manifest = archive.getinfo("board.json")
            if manifest.file_size > PROJECT_LIMIT:
                raise ValueError("Board manifest exceeds 72 MiB.")
            package = json.loads(archive.read(manifest).decode("utf-8"))
            if (package.get("format") != "mg-canvas.archive" or type(package.get("version")) is not int
                    or package["version"] != 1):
                raise ValueError("Unsupported MG Canvas archive.")
            assets = package["document"]["assets"]
            expected = {asset_entry(key) for key in assets}
            entries = archive.infolist()
            if len(entries) != len(expected) + 1 or set(archive.namelist()) != expected | {"board.json"}:
                raise BadZipFile("Archive entries do not match the manifest.")
            if sum(entry.file_size for entry in entries if entry.filename != "board.json") > ASSET_LIMIT:
                raise ValueError("Combined resources exceed 48 MiB.")
            yield package, archive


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


def write_new_copy(output, package, archive):
    manifest = json.dumps(package, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    encoded = manifest.encode("utf-8", errors="backslashreplace")
    if len(encoded) > PROJECT_LIMIT:
        raise ValueError("Project content exceeds 72 MiB.")
    # Publish only after every entry has been copied and its CRC checked by ZipFile.
    with new_output(output) as staged:
        if archive is None:
            staged.write_bytes(encoded)
        else:
            with ZipFile(staged, "w") as dest:
                for entry in archive.infolist():
                    if entry.filename != "board.json":
                        with archive.open(entry) as src, dest.open(entry.filename, "w") as target:
                            copyfileobj(src, target)
                dest.writestr("board.json", encoded, compress_type=ZIP_DEFLATED)
        size = staged.stat().st_size
        if size > PROJECT_LIMIT:
            raise ValueError("Output exceeds 72 MiB.")
    return size
