import io
import json
import os
import shutil
from typing import Any
from PIL import Image
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
NOTE = """# Under a picture

Ordinary words, and *some* of them `marked up`, with a [link](https://example.com),
and a bit of **weight** in the middle of a sentence that runs on long enough to be read
rather than glanced at.

> A quote, in the muted colour - the first thing a wash takes.

> [!note] A callout
> Keeps a fill of its own.

| A table | with rows |
| --- | --- |
| one | two |

```js
const code = 'keeps its own block'
```
"""
LONG = "# A long note\n\n" + "\n\n".join(
    f"Paragraph {n}: ordinary words that run on long enough to wrap at least once in a pane "
    f"of ordinary width, so that scrolling has something to lay out and paint." for n in range(400)
)
PICTURES = {
    "bright": """
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#7cc4ff'); g.addColorStop(0.6, '#e8f6ff'); g.addColorStop(1, '#ffe08a')
      c.fillStyle = g; c.fillRect(0, 0, w, h)
      c.fillStyle = '#ffffff'
      for (const [x, y, r] of [[0.2, 0.25, 0.12], [0.3, 0.22, 0.1], [0.7, 0.3, 0.14]]) {
        c.beginPath(); c.arc(x * w, y * h, r * w, 0, 7); c.fill()
      }
    """,
    "dark": """
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#02030a'); g.addColorStop(1, '#1b2350')
      c.fillStyle = g; c.fillRect(0, 0, w, h)
      c.fillStyle = '#ffffff'
      for (let i = 0; i < 400; i++) c.fillRect((i * 7919) % w, (i * 104729) % h, 3, 3)
      c.beginPath(); c.arc(0.15 * w, 0.2 * h, 0.07 * w, 0, 7); c.fill()
    """,
    "checks": """
      for (let y = 0; y < h; y += 40) for (let x = 0; x < w; x += 40) {
        c.fillStyle = ((x + y) / 40) % 2 ? '#ffffff' : '#000000'; c.fillRect(x, y, 40, 40)
      }
    """,
}
TAKE = """
async ([paint, side]) => {
  const w = 2400, h = 1500
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const c = canvas.getContext('2d')
  new Function('c', 'w', 'h', paint)(c, w, h)
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  return window.ordenApp.wallpaper.take(blob, side ?? 'light')
}
"""
FILTERS = """
() => [...document.querySelectorAll('*')]
  .filter((one) => {
    const style = getComputedStyle(one)
    return (style.backdropFilter && style.backdropFilter !== 'none') || (style.filter && style.filter.includes('blur'))
  })
  .map((one) => one.tagName.toLowerCase() + '.' + [...one.classList].join('.'))
"""
BOXES = """
() => {
  const bar = document.querySelector('[data-chrome="top"], .titlebar, header')?.getBoundingClientRect()
  const side = document.querySelector('.sidebar, aside')?.getBoundingClientRect()
  const tree = [...document.querySelectorAll('.orden-row')].map((one) => one.getBoundingClientRect())
  const lowest = Math.max(0, ...tree.filter((r) => side && r.left < side.right).map((r) => r.bottom))
  const lines = [...document.querySelectorAll('.cm-line')].map((one) => one.getBoundingClientRect())
  const editor = document.querySelector('.cm-editor')?.getBoundingClientRect()
  const last = Math.max(0, ...lines.map((r) => r.bottom))
  const ink = (name, where = document.body) => {
    const probe = document.createElement('span')
    probe.style.color = `var(${name})`
    where.append(probe)
    const said = getComputedStyle(probe).color
    probe.remove()
    return said
  }
  const barNode = document.querySelector('[data-chrome="top"], .titlebar, header') ?? document.body
  const sideNode = document.querySelector('.sidebar, aside') ?? document.body
  return {
    bar: bar ? [bar.right - 260, bar.top + 4, bar.right - 160, bar.bottom - 4] : null,
    side: side ? [side.left + 8, lowest + 24, side.right - 8, side.bottom - 48] : null,
    paper: editor ? [editor.left + 24, last + 24, editor.right - 24, Math.min(editor.bottom - 12, last + 200)] : null,
    muted: ink('--muted'),
    barMuted: ink('--muted', barNode),
    sideMuted: ink('--muted', sideNode),
    text: ink('--text'),
    bg: ink('--bg'),
  }
}
"""
def channels(said: str) -> tuple[int, int, int]:
    parts = [float(one) for one in said[said.index("(") + 1 : said.index(")")].replace(",", " ").split()[:3]]
    return (round(parts[0]), round(parts[1]), round(parts[2]))
def luminance(rgb: tuple[int, int, int]) -> float:
    def linear(c: float) -> float:
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (linear(one) for one in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
def ratio(one: tuple[int, int, int], two: tuple[int, int, int]) -> float:
    light, dark = sorted((luminance(one), luminance(two)), reverse=True)
    return round((light + 0.05) / (dark + 0.05), 2)
def worst(image: Image.Image, box: list[float], ink: tuple[int, int, int]) -> float:
    region = image.crop(tuple(round(one) for one in box)).convert("RGB")
    colours = {colour for _count, colour in region.getcolors(maxcolors=1 << 20) or []}
    return min(ratio(ink, colour) for colour in colours) if colours else 0.0
def keep_shot(page: Any, name: str) -> None:
    path = shot(page, name)
    also = os.environ.get("ORDEN_SHOTS_TOO")
    if also:
        os.makedirs(also, exist_ok=True)
        shutil.copy(path, os.path.join(also, f"{name}.png"))
def holds(what: str, found: float, floor: float) -> None:
    (say if found >= floor else wrong)(f"{what}: {found}:1 (at least {floor})")
def measure(page: Any, name: str, frame: float = 4.5, opaque: bool = False) -> None:
    boxes = page.evaluate(BOXES)
    image = Image.open(io.BytesIO(page.screenshot()))
    muted, text = channels(boxes["muted"]), channels(boxes["text"])
    for where in ("bar", "side"):
        if boxes[where]:
            ink = channels(boxes[f"{where}Muted"])
            holds(f"{name}: quiet ink on the {where}", worst(image, boxes[where], ink), frame)
    if not boxes["paper"]:
        wrong(f"{name}: no paper to measure")
        return
    holds(f"{name}: body text on the paper", worst(image, boxes["paper"], text), 7)
    holds(f"{name}: quiet ink on the paper", worst(image, boxes["paper"], muted), 4.5)
    if opaque:
        region = image.crop(tuple(round(one) for one in boxes["paper"])).convert("RGB")
        colours = {colour for _count, colour in region.getcolors(maxcolors=1 << 16) or []}
        bg = channels(boxes["bg"])
        (say if colours == {bg} else wrong)(f"{name}: Opaque is the paper as it was {bg}: {sorted(colours)[:3]}")
def bare(page: Any, name: str) -> None:
    boxes = page.evaluate(BOXES)
    if not boxes["paper"]:
        wrong(f"{name}: no paper to look at")
        return
    image = Image.open(io.BytesIO(page.screenshot()))
    region = image.crop(tuple(round(one) for one in boxes["paper"])).convert("RGB")
    colours = {colour for _count, colour in region.getcolors(maxcolors=1 << 20) or []}
    bg = channels(boxes["bg"])
    (wrong if colours <= {bg} else say)(f"{name}: the picture shows under the note as it is ({len(colours)} colours)")
def dial(page: Any, id: str, value: Any) -> None:
    page.evaluate(f"() => window.ordenApp.theme.set({json.dumps(id)}, {json.dumps(value)})")
    page.wait_for_timeout(700)
def fresh(browser: Any, scheme: str, note: str = NOTE, name: str = "Under a picture") -> Any:
    page = DRIVE.page(browser, viewport={"width": 1240, "height": 900}, color_scheme=scheme, reduced_motion="reduce")
    DRIVE.open(page)
    DRIVE.seed(page, note)
    DRIVE.open_note(page, name)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    return page
def wallpaper(browser: Any, scheme: str) -> None:
    page = fresh(browser, scheme)
    wait_for(page, "window.ordenApp.wallpaper", "the wallpaper store on the handle")
    page.evaluate("() => window.ordenApp.theme.select('wallpaper')")
    wait_for(page, "window.ordenApp.theme.settings.some((one) => one.id === 'ground')", "the wallpaper's dials")
    for picture, paint in PICTURES.items():
        if not page.evaluate(TAKE, [paint, "light"]):
            wrong(f"{scheme}: the {picture} picture was not taken")
            continue
        page.wait_for_timeout(500)
        for level in (0, 100, 50):
            dial(page, "ground", level)
            keep_shot(page, f"wallpaper-{scheme}-{picture}-tint-{level}")
            if level:
                measure(page, f"wallpaper {scheme} {picture} tint {level}", opaque=level == 100)
            else:
                bare(page, f"wallpaper {scheme} {picture} tint 0")
        if picture != "checks":
            continue
        for id, ends, start in (
            ("blur", (0, 60), 28),
            ("dim", (0, 90), 10),
            ("saturation", (0, 200), 100),
            ("grain", (100,), 0),
        ):
            for value in ends:
                dial(page, id, value)
                page.wait_for_timeout(600)
                keep_shot(page, f"wallpaper-{scheme}-{id}-{value}")
                sharp = id == "blur" and value == 0
                measure(page, f"wallpaper {scheme} {id} {value}", frame=6 if sharp else 4.5)
            dial(page, id, start)
    before = page.evaluate("() => localStorage.getItem('orden:theme-settings')")
    page.evaluate("() => window.ordenApp.theme.try('dim', 70)")
    page.wait_for_timeout(200)
    shown = page.evaluate("() => getComputedStyle(document.documentElement).getPropertyValue('--orden-dim').trim()")
    after = page.evaluate("() => localStorage.getItem('orden:theme-settings')")
    (say if shown == "70%" and before == after else wrong)(
        f"wallpaper {scheme}: a dial being dragged shows {shown} and keeps nothing ({before == after})"
    )
    page.evaluate("() => window.ordenApp.theme.set('dim', 10)")
    page.evaluate(TAKE, [PICTURES["dark"], "dark"])
    page.wait_for_timeout(600)
    sheet = page.evaluate("() => document.getElementById('orden-user-theme')?.textContent ?? ''")
    (say if ":root[data-theme='dark']" in sheet else wrong)(f"wallpaper {scheme}: the dark side has a picture of its own")
    keep_shot(page, f"wallpaper-{scheme}-own-dark")
    page.evaluate("() => window.ordenApp.settings.show('appearance')")
    page.wait_for_timeout(600)
    page.evaluate("() => document.querySelector('.sheet .pictures')?.scrollIntoView({ block: 'start' })")
    page.wait_for_timeout(300)
    box = page.evaluate(
        "() => { const one = document.querySelector('.sheet .picture .thumb'); if (!one) return null;"
        " const b = one.getBoundingClientRect(); return [b.left, b.top, b.width, b.height] }"
    )
    if box:
        left, top, width, height = box
        page.mouse.move(left + width / 2, top + height / 2)
        page.mouse.down()
        page.mouse.move(left + width * 0.6, top + height * 0.6, steps=4)
        page.mouse.move(left + width * 0.15, top + height * 0.85, steps=6)
        page.mouse.up()
        page.wait_for_timeout(500)
        focus = page.evaluate("() => window.ordenApp.wallpaper.held.main?.focus")
        kept = page.evaluate("() => JSON.parse(localStorage.getItem('orden:wallpaper') || '{}').focus")
        near = focus and abs(focus[0] - 0.15) < 0.05 and abs(focus[1] - 0.85) < 0.05
        (say if near and kept == focus else wrong)(f"wallpaper {scheme}: a drag on the thumbnail moved the focal point to {focus}, kept {kept}")
    else:
        wrong(f"wallpaper {scheme}: no thumbnail to drag")
    keep_shot(page, f"wallpaper-{scheme}-settings")
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    page.wait_for_timeout(300)
    filters = page.evaluate(FILTERS)
    (wrong if filters else say)(f"wallpaper {scheme}: filters on a frame: {filters[:5]}")
    page.context.close()
def glass(browser: Any, scheme: str) -> None:
    page = fresh(browser, scheme)
    page.evaluate("() => window.ordenApp.theme.select('glass')")
    wait_for(page, "getComputedStyle(document.documentElement).getPropertyValue('--glass-chrome')", "glass's sheet")
    page.wait_for_timeout(400)
    keep_shot(page, f"glass-{scheme}")
    measure(page, f"glass {scheme}")
    for id, value in (("tint", 0), ("follow", False), ("tab", False)):
        dial(page, id, value)
        keep_shot(page, f"glass-{scheme}-{id}-{value}")
        measure(page, f"glass {scheme} {id} {value}")
    for id, value in (("tint", 100), ("follow", True), ("tab", True)):
        dial(page, id, value)
    page.evaluate("() => window.ordenApp.settings.show('appearance')")
    page.wait_for_timeout(900)
    keep_shot(page, f"glass-{scheme}-settings")
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    filters = page.evaluate(FILTERS)
    (wrong if filters else say)(f"glass {scheme}: filters on a frame: {filters[:5]}")
    page.context.close()
SCROLL = """
() => new Promise((done) => {
  const scroller = document.querySelector('.cm-scroller')
  if (!scroller) return done(null)
  scroller.scrollTop = 0
  const frames = []
  let last = performance.now()
  const step = () => {
    const now = performance.now()
    frames.push(now - last)
    last = now
    scroller.scrollTop += 24
    if (frames.length < 120) requestAnimationFrame(step)
    else done(frames.slice(2))
  }
  requestAnimationFrame(step)
})
"""
def summary(frames: list[float]) -> str:
    ordered = sorted(frames)
    median = ordered[len(ordered) // 2]
    return f"{len(frames)} frames, median {median:.1f} ms, p95 {ordered[int(len(ordered) * 0.95)]:.1f} ms, worst {ordered[-1]:.1f} ms"
def cost(browser: Any) -> None:
    results: dict[str, dict[str, str]] = {}
    for look in ("default", "glass", "wallpaper-clear"):
        page = fresh(browser, "dark", LONG, "A long note")
        if look == "glass":
            page.evaluate("() => window.ordenApp.theme.select('glass')")
            wait_for(page, "window.ordenApp.theme.settings.some((one) => one.id === 'tint')", "glass's dials")
        elif look.startswith("wallpaper"):
            page.evaluate("() => window.ordenApp.theme.select('wallpaper')")
            wait_for(page, "window.ordenApp.theme.settings.some((one) => one.id === 'ground')", "the wallpaper's dials")
            page.evaluate(TAKE, [PICTURES["dark"], "light"])
            dial(page, "ground", 0)
        page.wait_for_timeout(600)
        scrolled = page.evaluate(SCROLL) or []
        page.click(".cm-content")
        page.keyboard.press("Control+End")
        page.evaluate("() => { window.__typing = null }")
        page.evaluate(
            "() => { const frames = []; let last = performance.now(); window.__typing = frames;"
            " const step = () => { const now = performance.now(); frames.push(now - last); last = now;"
            " if (window.__typing === frames) requestAnimationFrame(step) }; requestAnimationFrame(step) }"
        )
        page.keyboard.type("the quick brown fox jumps over the lazy dog " * 3, delay=16)
        typed = page.evaluate("() => { const frames = window.__typing.slice(2); window.__typing = null; return frames }")
        results[look] = {"scroll": summary(scrolled), "typing": summary(typed)}
        say(f"cost on {look}: scrolling {results[look]['scroll']}; typing {results[look]['typing']}")
        page.context.close()
    out = os.environ.get("ORDEN_SHOTS_TOO")
    if out:
        with open(os.path.join(out, "cost.json"), "w", encoding="utf-8") as file:
            json.dump(results, file, indent=2)
def drive(browser: Any) -> None:
    for scheme in ("dark", "light"):
        wallpaper(browser, scheme)
        glass(browser, scheme)
    cost(browser)
raise SystemExit(DRIVE.run(drive))
