"""Read both project formats in regression checks."""

import base64
from io import BytesIO
import json
from urllib.parse import quote
from zipfile import ZipFile


def project_payload(source):
    if isinstance(source, str) and source.startswith("MG-CANVAS-ZIP/1\n"):
        source = base64.b64decode(source.split("\n", 1)[1], validate=True)
    if not isinstance(source, bytes) or not source.startswith(b"PK\x03\x04"):
        return json.loads(source)
    with ZipFile(BytesIO(source)) as archive:
        package = json.loads(archive.read("board.json"))
        assert package["format"] == "mg-canvas.archive" and package["version"] == 1
        assets = {asset_id: base64.b64encode(archive.read(f"assets/{quote(asset_id, safe='')}.bin")).decode()
                  for asset_id in package["document"]["assets"]}
        return {**package, "format": "mg-canvas.project", "assets": assets}


def desktop_recovery_path(env, project):
    """Mirror the Windows host's canonical, case-preserving project key."""
    import hashlib
    from pathlib import Path
    instance = hashlib.sha256(env["MGCANVAS_INSTANCE"].encode()).hexdigest()
    name = str(project.resolve())
    name = name[0].upper() + name[1:]
    key = hashlib.sha256(name.encode("utf-16-le")).hexdigest()
    return Path(env["TEMP"]) / "mgcanvas-instances" / instance / "recovery" / "projects" / (key + ".mgcanvas-recovery")
