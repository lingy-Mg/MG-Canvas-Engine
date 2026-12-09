"""Generate Windows brand resources from the same vector mark used by the workbench."""
from io import BytesIO
from pathlib import Path

from PIL import Image
from resvg_py import svg_to_bytes


ROOT = Path(__file__).resolve().parents[1]
ICONS = ROOT / "src-tauri/icons"
MARK = (ROOT / "app/brand-mark.svg").read_text(encoding="utf-8")


def render(svg, width):
    return Image.open(BytesIO(svg_to_bytes(svg_string=svg, width=width))).convert("RGBA")


def installer_panel(name, width, height, artwork):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}">{artwork}</svg>'
    image = render(svg, width * 4).resize((width, height), Image.Resampling.LANCZOS)
    image.convert("RGB").save(ICONS / name)


if __name__ == "__main__":
    master = render(MARK, 1024)
    master.resize((512, 512), Image.Resampling.LANCZOS).save(ICONS / "icon.png")
    sizes = [(s, s) for s in (16, 20, 24, 32, 40, 48, 64, 128, 256)]
    master.save(ICONS / "icon.ico", sizes=sizes, bitmap_format="bmp")
    installer_panel("installer-header.bmp", 150, 57, f"""
      <rect width="150" height="57" fill="#ffffff"/>
      <g transform="translate(7 9) scale(.61)">{MARK}</g>
      <text x="54" y="26" font-family="Microsoft YaHei" font-size="16" font-weight="bold" fill="#151517">图个明白</text>
      <text x="54" y="43" font-family="Georgia" font-style="italic" font-size="15" fill="#595960">Map It Out</text>
    """)
    installer_panel("installer-sidebar.bmp", 164, 314, f"""
      <rect width="164" height="314" fill="#151517"/>
      <g transform="translate(15 29) scale(1.16)">{MARK}</g>
      <text x="23" y="139" font-family="Microsoft YaHei" font-size="27" font-weight="bold" fill="#f3f3f4">图个明白</text>
      <text x="22" y="169" font-family="Georgia" font-size="24" font-style="italic" fill="#ffac72">Map It Out</text>
      <g fill="none" stroke="#45454a" stroke-width="1.5">
        <path d="m-12 249 68-24 52 20 68-24m-188 52 68-24 52 20 68-24m-188 52 68-24 52 20 68-24"/>
        <path d="M56 225v88m52-68v72"/>
      </g>
      <circle cx="56" cy="249" r="4" fill="#ffac72"/>
    """)
