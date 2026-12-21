"""Measure a distinctive flat color in each canvas_snapshot tile, in world units.

Only use for artwork with a known marker color. An absent color can be intentional.
Requires Pillow. The input PNG is never edited.
"""
import argparse
import json
from pathlib import Path
from PIL import Image


def locate(path, sheet, color, tolerance=12):
    if color.startswith("#"):
        color = color[1:]
    if len(color) != 6 or not 0 <= tolerance < 256:
        raise ValueError("Expected RRGGBB and a tolerance in 0..255")
    rgb = bytes.fromhex(color)
    if len(rgb) != 3:
        raise ValueError("Expected RRGGBB")
    world = sheet["world"]
    scale = sheet["scale"]
    with Image.open(path) as source:
        if source.size != (sheet["width"], sheet["height"]) or max(source.size) > 2048:
            raise ValueError("Expected the original snapshot PNG and its matching receipt")
        image = source.convert("RGB")
    pixels = image.load()
    found = []
    for tile in sheet["frames"]:
        x0, y0, w, h = (tile[k] for k in ("x", "y", "width", "height"))
        if min(x0, y0) < 0 or min(w, h, scale) <= 0 or x0+w > image.width or y0+h > image.height:
            raise ValueError("Invalid tile or scale")
        # The renderer centers each world rectangle in an integer tile. Headers are outside.
        left = world["x"] - (w/scale-world["width"])/2
        top = world["y"] - (h/scale-world["height"])/2
        xa, ya, xb, yb, count = w, h, -1, -1, 0
        for y in range(h):
            for x in range(w):
                r, g, b = pixels[x0+x, y0+y]
                if abs(r-rgb[0]) <= tolerance and abs(g-rgb[1]) <= tolerance and abs(b-rgb[2]) <= tolerance:
                    xa, xb, ya, yb = min(xa,x), max(xb,x), min(ya,y), max(yb,y)
                    count += 1
        bounds = None if not count else dict(left=round(left+xa/scale,2), right=round(left+(xb+1)/scale,2),
                                             top=round(top+ya/scale,2), bottom=round(top+(yb+1)/scale,2))
        found.append({"time": tile["time"], "pixels": count, "bounds": bounds})
    return found


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("png", type=Path)
    parser.add_argument("receipt", type=Path, help="Single snapshot JSON reply or png --frames stdout")
    parser.add_argument("color", help="RRGGBB")
    parser.add_argument("--tolerance", type=int, default=12)
    args = parser.parse_args()
    print(json.dumps(locate(args.png, json.loads(args.receipt.read_text(encoding="utf-8-sig")), args.color, args.tolerance)))
