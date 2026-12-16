"""Package the approved transparent mark for the app, Windows, Android and README."""
import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / "src-tauri/icons"
ANDROID = ROOT / "src-tauri/gen/android/app/src/main/res"
MASTER = Image.open(ROOT / "app/brand-mark.png").convert("RGBA")
RESAMPLE = Image.Resampling.LANCZOS
DARK, LIGHT, ACCENT = "#19191c", "#fafafa", "#ff6000"


def mark(size):
    return MASTER.resize((size, size), RESAMPLE)


def lockup(width, height, scale, *, light=False):
    """Typeset at high resolution for the installer bitmaps and the bilingual header."""
    surface = Image.new("RGB", (width * scale, height * scale), "white" if light else DARK)
    draw = ImageDraw.Draw(surface)
    secondary = "#606067" if light else "#ffac78"

    def place(size, x, y):
        icon = mark(size * scale)
        surface.paste(icon, (x * scale, y * scale), icon)

    def label(x, y, words, points, font, fill):
        face = ImageFont.truetype(font, round(points * scale))
        draw.text((x * scale, y * scale), words, font=face, fill=fill, anchor="lt")

    def branches(x, y, unit):
        # A small mind map drawn on the same dotted grid as the editor.
        def box(a, b, c, d):
            return tuple(round(v * scale) for v in (x + a * unit, y + b * unit, x + c * unit, y + d * unit))

        for i in range(-11, 12):
            for j in range(-5, 6):
                draw.ellipse(box(i*20-1.4, j*20-1.4, i*20+1.4, j*20+1.4), fill="#39393d")
        for row in (-1, 0, 1):
            length = 134 if row == 0 else 100
            color = ACCENT if row == 0 else "#85858c"
            points = []
            for t in range(101):
                u = t / 100
                points.append(box(-68 + 108*u, row*65*u*u*(3-2*u), 0, 0)[:2])
            draw.line(points, fill=color, width=round(3*scale*unit))
            draw.rounded_rectangle(box(40, row*65-18, 40+length, row*65+18), round(18*scale*unit),
                                   fill="#39271e" if not row else "#242428", outline=color, width=round(2*scale*unit))
            draw.ellipse(box(55, row*65-5, 65, row*65+5), fill=color)
            draw.rounded_rectangle(box(76, row*65-2, 20+length, row*65+2), 2*scale, fill=color)
        draw.rounded_rectangle(box(-180, -29, -68, 29), round(14*scale*unit), fill=LIGHT)
        draw.ellipse(box(-150, -6, -138, 6), fill=DARK)
        draw.ellipse(box(-110, -6, -98, 6), fill=DARK)
        draw.line([box(-138, 0, -110, 0)[:2], box(-110, 0, 0, 0)[:2]], fill=DARK, width=round(4*scale*unit))

    if light:
        place(45, 4, 4)
        label(56, 11, "图个明白", 17, "msyhbd.ttc", DARK)
        label(56, 32, "Map It Out", 14, "seguisb.ttf", secondary)
    elif width == 164:
        place(88, 18, 20)
        label(23, 123, "图个明白", 28, "msyhbd.ttc", LIGHT)
        label(23, 164, "Map It Out", 22, "seguisb.ttf", secondary)
        branches(82, 253, .36)
    else:
        place(204, 58, 37)
        label(298, 81, "图个明白", 80, "msyhbd.ttc", LIGHT)
        label(302, 184, "Map It Out", 49, "seguisb.ttf", secondary)
        branches(874, 150, 1)
    return surface.resize((width, height), RESAMPLE)


def project_icon(style, size):
    # Give the motifs more space in Explorer's small-icon and details views.
    small = size <= 24
    image = Image.new("RGBA", (512, 512))
    draw = ImageDraw.Draw(image)
    edge = "#939fab"
    line = 18 if small else 7
    draw.rounded_rectangle((68, 16, 444, 496), 40, fill="#f8fafc", outline=edge, width=line)
    draw.polygon([(305, 14), (448, 157), (448, 14)], fill=(0, 0, 0, 0))
    draw.polygon([(305, 16), (305, 126), (308, 141), (321, 153), (444, 155)], fill="#c3cdd8")
    draw.line([(305, 19), (441, 155)], fill=edge, width=line)
    if style == "face":
        side = 314 if small else 278
        image.alpha_composite(mark(side), ((512 - side) // 2, 285 - side // 2))
    elif style == "branch":
        stroke, radius = (37, 48) if small else (27, 41)
        draw.line([(166, 286), (253, 286)], fill=ACCENT, width=stroke)
        draw.line([(346, 197), (253, 197), (253, 375), (346, 375)],
                  fill=ACCENT, width=stroke, joint="curve")
        for y in (197, 375):
            draw.ellipse((346-radius, y-radius, 346+radius, y+radius), fill=ACCENT)
        r = radius + 7
        draw.rounded_rectangle((166-r, 286-r, 166+r, 286+r), 29, fill=ACCENT)
    else:
        if not small:
            for y in (125, 180):
                draw.rounded_rectangle((122, y, 265, y+22), 11, fill="#b3bdc8")
        box = (12, 170, 489, 433) if small else (26, 241, 415, 435)
        draw.rounded_rectangle(box, 29, fill=ACCENT)
        font = ImageFont.truetype("segoeuib.ttf", 238 if small else 174)
        draw.text(((box[0]+box[2])/2, (box[1]+box[3])/2-6), "MG", font=font, anchor="mm", fill=DARK)
    return image.resize((size, size), RESAMPLE)


def generate(check):
    if MASTER.width != MASTER.height or MASTER.width < 512 or MASTER.getpixel((0, 0))[3]:
        raise ValueError("The brand master must be square with transparent padding and at least 512 px")
    stale = []

    def emit(path, image, **options):
        data = BytesIO()
        image.save(data, format=path.suffix[1:].upper(), **options)
        if check:
            if not path.exists() or path.read_bytes() != data.getvalue():
                stale.append(str(path.relative_to(ROOT)))
        else:
            path.write_bytes(data.getvalue())

    emit(ROOT / "app/brand-icon.png", mark(128))
    emit(ICONS / "icon.png", mark(512))
    sizes = [(s, s) for s in (16, 20, 24, 32, 40, 48, 64, 128, 256)]
    emit(ICONS / "icon.ico", MASTER, sizes=sizes, bitmap_format="bmp")
    for style in ("face", "branch", "tag"):
        frames = [project_icon(style, s) for s, _ in sizes]
        emit(ICONS / f"board-{style}.ico", frames[-1], sizes=sizes, append_images=frames[:-1])
    emit(ICONS / "installer-header.bmp", lockup(150, 57, 4, light=True))
    emit(ICONS / "installer-sidebar.bmp", lockup(164, 314, 4))
    emit(ROOT / "docs/images/map-it-out.png", lockup(1120, 300, 3))

    for density, ratio in (("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)):
        folder = ANDROID / f"mipmap-{density}"
        emit(folder / "ic_launcher.png", mark(int(48 * ratio)))
        # Keep both rays inside the circular mask, including the parallax allowance.
        for variant, dp, content in (("foreground", 108, 56), ("round", 48, 40)):
            size, side = int(dp * ratio), int(content * ratio)
            icon = Image.new("RGBA", (size, size))
            inset = (size - side) // 2
            if variant == "round":
                ImageDraw.Draw(icon).ellipse((0, 0, size-1, size-1), fill="white")
            icon.alpha_composite(mark(side), (inset, inset))
            emit(folder / f"ic_launcher_{variant}.png", icon)
    if stale:
        raise SystemExit("Regenerate brand assets: " + ", ".join(stale))
    print("Workbench, Windows, Android and documentation brand assets " + ("verified." if check else "generated."))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="check resources without overwriting them")
    generate(parser.parse_args().check)
