"""Optional asset regeneration using Python, fonttools[woff] and upstream TTFs.

Pass the directory containing Xiaolai-Regular.ttf, Kalam-Regular.ttf and
CaveatBrush-Regular.ttf. The normal offline JS build uses the checked-in files.
"""
from hashlib import sha256
from pathlib import Path
import sys

from fontTools import subset
from fontTools.ttLib import TTFont


SOURCES = {
    "Notes": ("Xiaolai", "e2f68daf0e72777a8cf58bc83de1b98634b251e537ddbfca24b0ae50d1802da2"),
    "Draft": ("Kalam", "57cecb63d4608019371954274ae1d8c397764debd5b19d4a33c1efa4dc923c0b"),
    "Journal": ("CaveatBrush", "e565bd7bffd895ca64f8d1cb77c816b9b38d9c010246386a07c9648592f6f282"),
}
DEST = Path(__file__).resolve().parents[1] / "assets" / "handwriting"


def include(code, chinese):
    if chinese:
        return (0x3000 <= code <= 0x303F or 0xFF00 <= code <= 0xFFEF or
                0x4E00 <= code <= 0x9FFF and bool(chr(code).encode("gb2312", errors="ignore")))
    return 0x20 <= code <= 0x24F or 0x1E00 <= code <= 0x1EFF or 0x2000 <= code <= 0x206F or code == 0x20AC


def natural_spacing(font):
    # Vary the slant, baseline and size once per character in the font. Keep
    # the original advances so the canvas still paints a line in one call.
    em = font["head"].unitsPerEm
    seen = set()
    for code, name in font.getBestCmap().items():
        if name in seen or not 0x4E00 <= code <= 0x9FFF:
            continue
        seen.add(name)
        glyph = font["glyf"][name]
        if glyph.numberOfContours <= 0:
            continue
        a, b, c, d = sha256(chr(code).encode()).digest()[:4]
        scale = .945 + a / 3200
        slope = .055 + (b - 128) / 2100
        tilt = (c - 128) / 2400
        rise = (d - 128) * em / 4200
        for i, (x, y) in enumerate(glyph.coordinates):
            dx, dy = x - em * .5, y - em * .38
            glyph.coordinates[i] = (round(em * .5 + dx * scale + dy * (slope - tilt)),
                                    round(em * .38 + dy * scale + dx * tilt + rise))
        glyph.recalcBounds(font["glyf"])
        font["hmtx"][name] = (font["hmtx"][name][0], glyph.xMin)


def generate(folder, family):
    source, digest = SOURCES[family]
    path = folder / (source + "-Regular.ttf")
    if sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected source version for {source}")
    font = TTFont(path, recalcTimestamp=False)
    options = subset.Options()
    options.hinting = False
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 8, 9, 11, 13, 14]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes={c for c in font.getBestCmap() if include(c, family == "Notes")})
    subsetter.subset(font)
    if family == "Notes":
        natural_spacing(font)
    display = "MG " + family
    names = {1: display, 2: "Regular", 3: display + " Regular", 4: display + " Regular",
             6: "MG" + family + "-Regular"}
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    for key, value in names.items():
        font["name"].setName(value, key, 3, 1, 0x0409)
    font.flavor = "woff2"
    font.save(DEST / (family + ".woff2"))


if __name__ == "__main__":
    for family in SOURCES:
        generate(Path(sys.argv[1]), family)
