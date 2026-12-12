import io
import os
import shutil
from typing import Any
from PIL import Image
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
NOTE = """# Under a picture

Ordinary words, and *some* of them `marked up`, with a [link](https://example.com),
on the note's own paper whatever is behind the frame.

> A quote, in the muted colour.
"""
REDUCED = "() => matchMedia('(prefers-reduced-transparency: reduce)').matches"
PICTURES = {
    "bright": """
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#7cc4ff'); g.addColorStop(0.6, '#e8f6ff'); g.addColorStop(1, '#ffe08a')
      c.fillStyle = g; c.fillRect(0, 0, w, h)
      c.fillStyle = '#ffffff'
      for (const [x, y, r] of [[0.2, 0.25, 0.12], [0.3, 0.22, 0.1], [0.7, 0.3, 0.14]]) {
        c.beginPath(); c.arc(x * w, y * h, r * w, 0, 7); c.fill()
      }
      c.fillStyle = '#fff6c0'; c.beginPath(); c.arc(0.85 * w, 0.12 * h, 0.06 * w, 0, 7); c.fill()
    """,
    "dark": """
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#02030a'); g.addColorStop(1, '#1b2350')
      c.fillStyle = g; c.fillRect(0, 0, w, h)
      c.fillStyle = '#ffffff'
      for (let i = 0; i < 400; i++) c.fillRect((i * 7919) % w, (i * 104729) % h, 3, 3)
      c.beginPath(); c.arc(0.15 * w, 0.2 * h, 0.07 * w, 0, 7); c.fill()
    """,
}
TAKE = """
async ([paint]) => {
  const w = 2400, h = 1500
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const c = canvas.getContext('2d')
  new Function('c', 'w', 'h', paint)(c, w, h)
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  const started = performance.now()
  const taken = await window.ordenApp.wallpaper.take(blob)
  return { taken, ms: Math.round(performance.now() - started), stored: localStorage.getItem('orden:wallpaper')?.length ?? 0 }
}
"""
SHEET = "(document.getElementById('orden-user-theme')?.textContent ?? '')"
FILTERS = """
() => [...document.querySelectorAll('*')]
  .filter((one) => {
    const style = getComputedStyle(one)
    return (style.backdropFilter && style.backdropFilter !== 'none') || (style.filter && style.filter.includes('blur'))
  })
  .map((one) => one.tagName.toLowerCase() + '.' + [...one.classList].join('.'))
"""
EMPTY = """
() => {
  const bar = document.querySelector('[data-chrome="top"], .titlebar, header')?.getBoundingClientRect()
  const side = document.querySelector('.sidebar, aside')?.getBoundingClientRect()
  const tree = [...document.querySelectorAll('.orden-row')].map((one) => one.getBoundingClientRect())
  const lowest = Math.max(0, ...tree.filter((r) => side && r.left < side.right).map((r) => r.bottom))
  const ink = (name) => {
    const probe = document.createElement('span')
    probe.style.color = `var(${name})`
    document.body.append(probe)
    const said = getComputedStyle(probe).color
    probe.remove()
    return said
  }
  const paper = document.querySelector('.cm-editor')?.getBoundingClientRect()
  return {
    bar: bar ? [bar.right - 260, bar.top + 4, bar.right - 160, bar.bottom - 4] : null,
    side: side ? [side.left + 8, lowest + 24, side.right - 8, side.bottom - 48] : null,
    paper: paper ? [paper.left + 4, paper.bottom - 60, paper.left + 60, paper.bottom - 10] : null,
    muted: ink('--muted'),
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
HOVERED = """
() => {
  const row = [...document.querySelectorAll('aside .orden-row')].find((one) => !one.classList.contains('is-on'))
  if (!row) return null
  const box = row.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, box: [box.right - 30, box.top + 3, box.right - 6, box.bottom - 3] }
}
"""
def measure(page: Any, name: str) -> None:
    boxes = page.evaluate(EMPTY)
    image = Image.open(io.BytesIO(page.screenshot()))
    ink = channels(boxes["muted"])
    row = page.evaluate(HOVERED)
    if row:
        page.mouse.move(row["x"], row["y"])
        page.wait_for_timeout(250)
        lit = Image.open(io.BytesIO(page.screenshot()))
        found = worst(lit, row["box"], ink)
        (say if found >= 4.5 else wrong)(f"{name}: quiet ink on a row under the pointer, worst pixel {found}:1")
        page.mouse.move(1200, 700)
        page.wait_for_timeout(250)
    for where in ("bar", "side"):
        if not boxes[where]:
            wrong(f"{name}: no {where} to measure")
            continue
        found = worst(image, boxes[where], ink)
        (say if found >= 4.5 else wrong)(f"{name}: quiet ink on the {where}, worst pixel {found}:1")
    if boxes["paper"]:
        region = image.crop(tuple(round(one) for one in boxes["paper"])).convert("RGB")
        colours = {colour for _count, colour in region.getcolors(maxcolors=1 << 16) or []}
        bg = channels(boxes["bg"])
        if colours != {bg}:
            wrong(f"{name}: the note's paper is not opaque {bg}: {sorted(colours)[:4]}")
        else:
            say(f"{name}: the note keeps its paper {bg}")
def keep_shot(page: Any, name: str) -> None:
    path = shot(page, name)
    also = os.environ.get("ORDEN_SHOTS_TOO")
    if also:
        os.makedirs(also, exist_ok=True)
        shutil.copy(path, os.path.join(also, f"{name}.png"))
TERMINAL = """async () => {
  const ws = window.ordenApp.workspace
  const spec = JSON.stringify({ shell: 'bash', folder: null, key: 'wallpaper-tint' })
  await ws.openUnsaved('terminal', spec, 'Shell', null, true)
  ws.showPanel('tree')
}"""
TERMINAL_READY = """async () => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  if (!session?.term.element?.getElementsByClassName('xterm-screen')[0]?.getBoundingClientRect().width) return false
  if (!session.written) {
    session.written = true
    await new Promise((done) => session.term.write('$ ls\\r\\nnotes  pictures  todo.md\\r\\n$ ', done))
  }
  return true
}"""
GROUNDS = """
(selector) => {
  const alpha = (said) => {
    const parts = said.match(/[\\d.]+/g)?.map(Number) ?? []
    return said.startsWith('rgba') || said.includes('/') ? (parts[3] ?? 1) : said === 'transparent' ? 0 : 1
  }
  const page = document.querySelector(selector)
  const pane = page?.closest('.pane')
  const card = pane?.querySelector(':scope > .card')
  const ground = (one) => (one ? alpha(getComputedStyle(one).backgroundColor) : 0)
  return page && pane ? { page: ground(page), pane: Math.max(ground(pane), ground(card)) } : null
}
"""
def transparency(media: Any, scheme: str, asked: str) -> None:
    media.send("Emulation.setEmulatedMedia", {"features": [
        {"name": "prefers-color-scheme", "value": scheme},
        {"name": "prefers-reduced-motion", "value": "reduce"},
        {"name": "prefers-reduced-transparency", "value": asked},
    ]})
def opaque(page: Any, scheme: str, media: Any) -> None:
    page.evaluate("() => window.ordenApp.theme.set('ground', 50)")
    wait_for(page, f"{SHEET}.includes('--wallpaper-tint: 50%;')", "the tint at 50%")
    transparency(media, scheme, "reduce")
    wait_for(page, REDUCED, "reduced transparency asked for")
    page.evaluate("() => window.ordenApp.settings.show('appearance')")
    wait_for(page, "!!document.querySelector('.pane .sheet')", "Settings in a pane")
    grounds = page.evaluate(GROUNDS, ".pane .sheet")
    page.evaluate(TERMINAL)
    wait_for(page, TERMINAL_READY, "the terminal's screen")
    terminal = page.evaluate(GROUNDS, ".pane .terminal")
    for name, seen in (("Settings", grounds), ("the terminal", terminal)):
        laid = bool(seen) and seen["pane"] == 1 and seen["page"] == 0
        (say if laid else wrong)(f"{scheme}, reduced transparency: {name} lies on an opaque pane: {seen}")
    page.evaluate("() => window.ordenApp.workspace.closeMany(window.ordenApp.workspace.tabs.filter((tab) => tab.kind !== 'note').map((tab) => tab.id))")
    transparency(media, scheme, "no-preference")
    wait_for(page, f"!({REDUCED})()", "transparency allowed again")
    page.evaluate("() => window.ordenApp.theme.set('ground', 100)")
def tints(page: Any, scheme: str) -> None:
    initial = page.evaluate("() => window.ordenApp.theme.settings.find((one) => one.id === 'ground')?.initial")
    say(f"{scheme}: the Tint starts at {initial}%")
    page.evaluate(TAKE, [PICTURES["bright"]])
    wait_for(page, f"{SHEET}.includes('--wallpaper-picture:')", "the picture in the sheet")
    for tint in (0, initial, 90):
        page.evaluate(f"() => window.ordenApp.theme.set('ground', {tint})")
        wait_for(page, f"{SHEET}.includes('--wallpaper-tint: {tint}%;')", f"the tint at {tint}%")
        floor = page.evaluate(f"() => Number(/--wallpaper-floor-{scheme}: (\\d+)%;/.exec({SHEET})?.[1] ?? -1)")
        (say if (floor == 0) == (tint == 0) else wrong)(f"{scheme}, tint {tint}: the readability scrim is {floor}%")
        DRIVE.open_note(page, "Under a picture")
        page.wait_for_timeout(300)
        keep_shot(page, f"tint-{tint}-{scheme}-note")
        page.evaluate("() => window.ordenApp.settings.show('appearance')")
        wait_for(page, "!!document.querySelector('.pane .sheet')", "Settings in a pane")
        page.wait_for_timeout(300)
        keep_shot(page, f"tint-{tint}-{scheme}-settings")
        grounds = page.evaluate(GROUNDS, ".pane .sheet")
        page.evaluate(TERMINAL)
        wait_for(page, TERMINAL_READY, "the terminal's screen")
        page.wait_for_timeout(300)
        keep_shot(page, f"tint-{tint}-{scheme}-terminal")
        terminal = page.evaluate(GROUNDS, ".pane .terminal")
        for name, seen in (("Settings", grounds), ("the terminal", terminal)):
            if not seen:
                wrong(f"{scheme}, tint {tint}: {name} is not in a pane")
                continue
            laid = abs(seen["pane"] - tint / 100) < 0.02 and seen["page"] == 0
            (say if laid else wrong)(f"{scheme}, tint {tint}: {name} lies on the pane's tint: {seen}")
        page.evaluate("() => window.ordenApp.workspace.closeMany(window.ordenApp.workspace.tabs.filter((tab) => tab.kind !== 'note').map((tab) => tab.id))")
    page.evaluate("() => window.ordenApp.theme.set('ground', 100)")
def drive(browser: Any) -> None:
    for scheme in ("dark", "light"):
        page = DRIVE.page(browser, viewport={"width": 1240, "height": 760}, color_scheme=scheme, reduced_motion="reduce")
        said = page.evaluate(REDUCED)
        media = page.context.new_cdp_session(page)
        transparency(media, scheme, "no-preference")
        say(f"{scheme}: the system asks for reduced transparency: {said}; the page is given none: {not page.evaluate(REDUCED)}")
        DRIVE.open(page)
        DRIVE.seed(page, NOTE)
        DRIVE.open_note(page, "Under a picture")
        page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
        page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
        wait_for(page, "window.ordenApp.wallpaper", "the wallpaper store on the handle")
        page.evaluate("() => window.ordenApp.theme.select('wallpaper')")
        wait_for(page, f"{SHEET}.includes('--wallpaper-field')", "the wallpaper's sheet")
        wait_for(page, "window.ordenApp.theme.settings.some((one) => one.id === 'ground')", "the theme's dials")
        gone = page.evaluate("() => window.ordenApp.theme.settings.filter((one) => ['content', 'fit'].includes(one.id)).map((one) => one.id)")
        (wrong if gone else say)(f"{scheme}: the Content and Fit settings are gone: {gone or 'none left'}")
        page.evaluate("() => window.ordenApp.theme.set('ground', 100)")
        page.wait_for_timeout(300)
        keep_shot(page, f"field-{scheme}")
        measure(page, f"{scheme}, the accent field")
        for picture, paint in PICTURES.items():
            result = page.evaluate(TAKE, [paint])
            if not result["taken"]:
                wrong(f"{scheme}: the {picture} picture was not taken")
                continue
            say(f"{scheme}, {picture}: taken in {result['ms']} ms, {result['stored']} characters kept")
            wait_for(page, f"{SHEET}.includes('--wallpaper-picture:')", "the picture in the sheet")
            page.wait_for_timeout(300)
            keep_shot(page, f"{picture}-{scheme}")
            measure(page, f"{scheme}, {picture}")
        tints(page, scheme)
        opaque(page, scheme, media)
        page.evaluate("() => window.ordenApp.workspace.closeMany(window.ordenApp.workspace.tabs.map((tab) => tab.id))")
        page.wait_for_timeout(500)
        keep_shot(page, f"empty-{scheme}")
        DRIVE.open_note(page, "Under a picture")
        filters = page.evaluate(FILTERS)
        if filters:
            wrong(f"{scheme}: something filters on every frame: {filters[:5]}")
        else:
            say(f"{scheme}: nothing filters anything on a frame")
        if scheme == "dark":
            before = page.evaluate("() => window.ordenApp.wallpaper.held.main.picture.length")
            page.evaluate("() => window.ordenApp.theme.set('blur', 56)")
            wait_for(page, "window.ordenApp.wallpaper.held.main?.blur === 56", "the picture made at the new blur")
            wait_for(
                page,
                "JSON.parse(localStorage.getItem('orden:wallpaper')).blur === 56",
                "the new blur kept once the dial rests",
            )
            after = page.evaluate("() => window.ordenApp.wallpaper.held.main.picture.length")
            say(f"blur 28 -> 56: the kept picture went from {before} to {after} characters")
            keep_shot(page, "dark-blur-56")
            measure(page, "dark, dark picture at blur 56")
            page.add_init_script(
                """
                (() => {
                  const look = () => {
                    const app = document.getElementById('app')
                    if (!app || !app.childElementCount) return requestAnimationFrame(look)
                    const sheet = document.getElementById('orden-user-theme')
                    window.__firstFramePicture = !!sheet && sheet.textContent.includes('--wallpaper-picture:')
                  }
                  requestAnimationFrame(look)
                })()
                """
            )
            page.reload(wait_until="domcontentloaded")
            DRIVE.ready(page)
            if page.evaluate("() => window.__firstFramePicture") is True:
                say("the next launch's first frame wears the picture")
            else:
                wrong("the next launch's first frame did not wear the picture")
        page.context.close()
raise SystemExit(DRIVE.run(drive))
