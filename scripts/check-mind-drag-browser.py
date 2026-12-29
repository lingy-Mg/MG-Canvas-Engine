"""Exercise mind map branch previews, cancellation, reparenting and undo in Chrome."""
from io import BytesIO
from pathlib import Path
from runpy import run_path

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
from workspace_browser_controls import set_workspace_theme

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist/qa/mind-drag"
H = run_path(str(ROOT / "scripts/check-editor-interactions-browser.py"))


def fixture():
    rows = [
        ("root", "周末露营", ["plan", "camp", "gear"]),
        ("plan", "行前准备", ["book", "check"]),
        ("book", "预订营位", []), ("check", "确认天气", []),
        ("camp", "营地活动", ["walk", "stars"]),
        ("walk", "溪边徒步", []), ("stars", "夜间观星", []),
        ("gear", "装备清单", ["tent", "food"]),
        ("tent", "帐篷与睡袋", []), ("food", "餐具与饮水", []),
    ]
    topics = {key: dict(id=key, text=text, childIds=children, collapsed=False)
              for key, text, children in rows}
    return H["project"](dict(H["mind"](), topics=topics))


def check(board, theme):
    page = board.p
    mouse = page.mouse
    if theme == "dark":
        set_workspace_theme(page, theme)
    board.open(fixture())
    before = board.objects()
    zoom = board.read()["viewport"]["zoom"]
    labels = page.evaluate("paintedLabels")
    source = labels["装备清单"]
    target = labels["行前准备"]

    def shot(name):
        board.frame()
        return Image.open(BytesIO(page.screenshot(path=OUT / f"{theme}-{name}.png"))).convert("RGB")

    def drag_to(point):
        mouse.move(*source)
        mouse.down()
        mouse.move(*point, steps=8)
        board.frame()

    def at_start():
        page.wait_for_function("""([x,y]) => {
            const [px,py] = paintedLabels['装备清单'];
            return Math.hypot(px-x,py-y) < 1;
        }""", arg=source)

    # Start well away from any same-level slot. Both child captions should
    # follow the same offset, even when there is no valid drop target.
    initial = shot("start")
    dx, dy = -300 * zoom, target[1] - source[1] - 108 * zoom
    drag_to((source[0] + dx, source[1] + dy))
    delta = ImageChops.difference(initial, shot("blank")).convert("L")
    changes = {}
    for title in ("装备清单", "帐篷与睡袋", "餐具与饮水"):
        x, y = labels[title]
        patch = delta.crop((x + dx - 46, y + dy - 14, x + dx + 46, y + dy + 14))
        changes[title] = sum(patch.histogram()[24:])

    edge = (target[0], target[1] - 24 * zoom)
    mouse.move(*edge, steps=8)
    page.wait_for_timeout(130)  # Capture the settled hint rather than its first frame.
    shot("insert")
    mouse.move(*target)
    shot("child")
    page.keyboard.press("Escape")
    mouse.up()
    board.frame()
    assert board.objects() == before and not board.read()["canUndo"]
    at_start()
    assert board.canvas.evaluate("canvas => canvas.style.cursor") != "grabbing"

    drag_to(target)
    page.evaluate("""() => window.addEventListener('pointerup', () => {
        window.landing = [];
        window.paintedLabels = new Proxy({}, {
            set(labels, title, point) {
                if (title === '装备清单') landing.push(point);
                return Reflect.set(labels, title, point);
            }
        });
    }, {capture:true, once:true})""")
    mouse.up()
    board.frame()
    moved = board.objects()["map"]["topics"]
    assert moved["root"]["childIds"] == ["plan", "camp"]
    assert moved["plan"]["childIds"] == ["book", "check", "gear"]
    assert moved["gear"]["childIds"] == ["tent", "food"]
    # Even when motion is reduced, the first post-release paint must not
    # flash the old branch at the bottom before settling in the top half.
    landing = page.evaluate("landing")
    board.key("Control+z")
    assert board.objects() == before and not board.read()["canUndo"]
    assert min(changes.values()) > 70, changes
    assert landing and landing[0][1] < (source[1] + target[1]) / 2, landing
    at_start()

    drag_to(edge)
    mouse.up()
    board.frame()
    assert board.objects()["map"]["topics"]["root"]["childIds"] == ["gear", "plan", "camp"]
    board.key("Control+z")
    assert board.objects() == before and not board.read()["canUndo"]
    at_start()

    drag_to(labels["餐具与饮水"])
    mouse.up()
    board.frame()
    assert board.objects() == before and not board.read()["canUndo"]


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(channel="chrome", headless=True) as browser:
        for theme, motion in (("light", "no-preference"), ("dark", "reduce")):
            with browser.new_context(viewport=dict(width=1280, height=850), reduced_motion=motion) as context:
                errors = []
                context.on("weberror", lambda error: errors.append(str(error.error)))
                context.add_init_script(H["RENDER_PROBE"])
                page = context.new_page()
                page.goto(H["PREVIEW"].as_uri())
                check(H["Editor"](page), theme)
                assert not errors, errors
                print("Verified branch drag, Escape, reparenting, reorder, cycle guard and undo", theme, motion)
