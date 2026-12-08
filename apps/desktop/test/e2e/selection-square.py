import io
import json
from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
WRAPS = "A paragraph long enough to wrap over the width of the page, so that a selection in it has rows of its own. " * 3
NOTE = f"""# Selecting a heading

{WRAPS}

Tight one
Tight two
Tight three with `code` and **bold** in it

- a bullet
- a longer bullet than the one above it

```ts
const answer = 42
const arabic = 'مرحبا بالعالم'
const thai = 'ผู้ใหญ่'

const last = 1
```

עברית קו של טקסט מימין לשמאל, ואחריו עוד מילים כדי שהבחירה תמשך.

Both ways: hello עברית קו של world טקסט and on

The last paragraph.
"""
CASES = {
    "word": ("paragraph long", "long"),
    "heading": ("Selecting", "a heading"),
    "wrapped": ("long enough", "has rows"),
    "paragraph": ("A paragraph", "rows of its own. A"),
    "heading-down": ("a heading", "paragraph long"),
    "empty-line": ("a heading", "\n\nA par"),
    "two-lines": ("one\nTight", "Tight two"),
    "three-lines": ("one\nTight", "three"),
    "list": ("bullet\n", "longer"),
    "code-two": ("answer", "const arabic"),
    "code-scripts": ("arabic", "const thai = 'ผู้"),
    "code-empty": ("thai", "const last"),
    "rtl": ("קו של טקסט מימין", "לשמאל"),
    "both-ways": ("hello", "קו של world"),
    "all": ("Selecting", "last paragraph"),
}
BOARD = {"nodes": [{"id": "t", "type": "text", "text": WRAPS + "\n\nTight one\nTight two", "x": 0, "y": 0, "width": 320, "height": 320}], "edges": []}
BARE = """
html, body { background: rgb(40 44 52) !important }
body * { visibility: hidden !important }
.cm-content { visibility: visible !important; opacity: 0 !important }
.cm-selectionLayer *, .cm-orden-selection * { visibility: visible !important }
"""
GROUND = (40, 44, 52)
def apart(image: Image.Image, shade: tuple) -> Image.Image:
    red, green, blue = ImageChops.difference(image, Image.new("RGB", image.size, shade)).split()
    return ImageChops.lighter(ImageChops.lighter(red, green), blue).point(lambda one: 255 if one else 0)
PICK = "([from, to]) => window.orden.dispatch({ selection: { anchor: from, head: to } })"
def look(page: Page, name: str, bounds: dict, soft_rim: bool = False) -> None:
    page.wait_for_timeout(300)
    image = Image.open(io.BytesIO(page.screenshot(clip=bounds))).convert("RGB")
    shades = sorted(((count, shade) for count, shade in image.getcolors(1 << 20) or [] if shade != GROUND), reverse=True)
    if not shades:
        wrong(f"[{name}] nothing is drawn")
        return
    painted = apart(image, GROUND)
    odd = ImageChops.multiply(painted, apart(image, shades[0][1]))
    if soft_rim:
        odd = ImageChops.multiply(odd, painted.filter(ImageFilter.MinFilter(3)))
    stray = odd.histogram()[255]
    turned = painted.transpose(Image.Transpose.TRANSPOSE)
    columns = [turned.crop((0, x, turned.width, x + 1)).tobytes() for x in range(turned.height)]
    gaps = sum(column.strip(b"\0").count(0) for column in columns)
    said = f"[{name}] {shades[0][0]} pixels of one shade, {stray} of another, {gaps} left out"
    if not stray and not gaps:
        say(f"ok   {said}")
        return
    wrong(said)
    DRIVE.shots.mkdir(parents=True, exist_ok=True)
    image.save(DRIVE.shots / f"{name}.png")
def note(browser: Browser, scheme: str, ratio: float) -> None:
    page = DRIVE.page(browser, viewport={"width": 1100, "height": 1100}, color_scheme=scheme, device_scale_factor=ratio)
    DRIVE.open(page)
    DRIVE.seed(page, NOTE, verbatim=True)
    DRIVE.open_note(page, "Selecting")
    wait_for(page, "window.orden && document.querySelector('.cm-content')", "the editor")
    page.wait_for_timeout(700)
    page.evaluate("() => window.orden.focus()")
    doc = page.evaluate("() => window.orden.state.doc.toString()")
    page.evaluate(PICK, [doc.index("Selecting"), doc.index("last paragraph")])
    page.wait_for_timeout(400)
    DRIVE.shot(page, f"note-{scheme}-{ratio}")
    page.add_style_tag(content=BARE)
    box = page.locator(".cm-content").first.bounding_box()
    assert box
    bounds = {"x": box["x"], "y": box["y"], "width": box["width"], "height": min(box["height"], 1080 - box["y"])}
    for name, (start, end) in CASES.items():
        first = doc.index(start)
        page.evaluate(PICK, [first, doc.index(end, first) + len(end)])
        look(page, f"{scheme}-{ratio}-{name}", bounds)
    page.close()
def card(browser: Browser, scale: float) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 900}, color_scheme="dark")
    DRIVE.open(page)
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's handles")
    path = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')") + "/Square.canvas"
    page.evaluate(
        "async ([path, text]) => { const ws = window.ordenApp.workspace;"
        " await window.ordenApp.tasks().then((t) => t.writeFile(path, text));"
        " await ws.loadTree(); await ws.openEntry(path, { activate: true }) }",
        [path, json.dumps(BOARD)],
    )
    where = '.node[data-id="t"]'
    wait_for(page, f"!!document.querySelector('{where}')", "the card")
    page.evaluate("(scale) => { window.ordenApp.workspace.active.camera = { x: 160, y: 40, scale } }", scale)
    page.wait_for_timeout(600)
    page.locator(where).first.click(position={"x": 12, "y": 12})
    page.keyboard.press("Enter")
    wait_for(page, f"!!document.querySelector('{where} .cm-content')", "the card to open")
    page.wait_for_timeout(400)
    page.keyboard.press("Control+Home")
    page.add_style_tag(content=BARE)
    page.wait_for_timeout(400)
    bounds = page.locator(f"{where} .cm-scroller").first.bounding_box()
    assert bounds
    bounds = {"x": bounds["x"] - 4, "y": bounds["y"] - 4, "width": bounds["width"] + 8, "height": bounds["height"] + 8}
    for name, keys in {"two-rows": ["Shift+ArrowDown"], "rows": ["Shift+ArrowDown"] * 3, "all": ["Control+a"]}.items():
        page.keyboard.press("Control+Home")
        for _ in range(4):
            page.keyboard.press("ArrowRight")
        for key in keys:
            page.keyboard.press(key)
        look(page, f"card-{scale}-{name}", bounds, soft_rim=scale != 1)
    page.close()
def drive(browser: Browser) -> None:
    for scheme, ratio in (("dark", 1), ("light", 2)):
        note(browser, scheme, ratio)
    for scale in (0.73, 1, 1.37, 2.1):
        card(browser, scale)
raise SystemExit(DRIVE.run(drive, "a selection is square, without a gap or a doubled shade"))
