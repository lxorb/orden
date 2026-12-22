import math
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
WARM_NIGHT = """
() => {
  const style = document.createElement('style')
  style.textContent = `[data-theme='dark'] { --bg: #1c1814; --surface: #221d18; --surface-2: #29231d; --surface-3: #322a23;
    --text-strong: #f3e9d8; --canvas-dot: #352d26; --accent: #e0895c; --accent-soft: rgb(224 137 92 / 0.14); --accent-line: rgb(224 137 92 / 0.42) }
    [data-theme='light'] { --bg: #faf6ee; --surface: #f4eee2; --surface-2: #ece4d5; --surface-3: #e1d7c4; --canvas-dot: #ded3bd;
    --accent: #9e4c24; --accent-soft: rgb(158 76 36 / 0.1); --accent-line: rgb(158 76 36 / 0.38) }`
  document.head.append(style)
}
"""
LASSO_LOOK = """
() => {
  const seen = (all) => [...all].find((one) => one.getClientRects().length > 0)
  const line = seen(document.querySelectorAll('.lasso path.line'))
  const ground = seen(document.querySelectorAll('.lasso path.ground'))
  if (!line || !ground) return null
  const box = line.getBoundingClientRect()
  const rgb = (text) => (text.match(/[\\d.]+/g) ?? []).slice(0, 3).map(Number)
  const lum = ([r, g, b]) => {
    const one = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * one(r) + 0.7152 * one(g) + 0.0722 * one(b)
  }
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  const probe = document.createElement('div')
  probe.style.color = 'var(--surface)'
  document.body.append(probe)
  const surface = rgb(getComputedStyle(probe).color)
  probe.remove()
  const stroke = rgb(getComputedStyle(line).stroke)
  return { wide: box.width, tall: box.height, contrast: ratio(stroke, surface), ground: rgb(getComputedStyle(ground).stroke).join(','), surface: surface.join(',') }
}
"""
STROKES = "async () => { await window.ordenApp.workspace.writeNow(); return (JSON.parse(window.ordenApp.workspace.active.note.latest).orden?.ink ?? []).length }"
def made(page: Page, maker: str, name: str) -> dict:
    page.evaluate(
        "async ([maker, name]) => { const ws = window.ordenApp.workspace; await ws[maker](ws.activeSpace.root, name) }",
        [maker, name],
    )
    page.wait_for_selector(".canvas:visible, .pages:visible")
    page.wait_for_timeout(600)
    surface = page.locator(".canvas:visible, .pages:visible").first
    surface.focus()
    box = surface.bounding_box()
    assert box
    return box
def scribble(page: Page, box: dict, rows: int = 3) -> None:
    page.keyboard.press("d")
    for row in range(rows):
        x, y = box["x"] + box["width"] / 2 - 140, box["y"] + 180 + row * 40
        page.mouse.move(x, y)
        page.mouse.down()
        for step in range(1, 15):
            page.mouse.move(x + step * 20, y + (8 if step % 2 else -8))
        page.mouse.up()
    page.wait_for_timeout(300)
def lasso_seen(page: Page, maker: str, label: str) -> None:
    box = made(page, maker, f"lasso-{label}")
    scribble(page, box)
    page.keyboard.press("q")
    cx, cy = box["x"] + box["width"] / 2, box["y"] + 220
    ring = [(cx + 210 * math.cos(at / 24 * 2 * math.pi), cy + 100 * math.sin(at / 24 * 2 * math.pi)) for at in range(24)]
    page.mouse.move(*ring[0])
    page.mouse.down()
    for spot in ring[1:]:
        page.mouse.move(*spot, steps=2)
    page.wait_for_timeout(150)
    look = page.evaluate(LASSO_LOOK)
    shot(page, f"lasso-{label}")
    if look is None:
        wrong(f"[{label}] a lasso being drawn shows nothing")
    elif look["wide"] < 300 or look["tall"] < 150:
        wrong(f"[{label}] the lasso line is not where it was drawn: {look}")
    elif look["contrast"] < 3:
        wrong(f"[{label}] the lasso line stands {look['contrast']:.2f} to one against the page, under 3")
    elif look["ground"] != look["surface"]:
        wrong(f"[{label}] the lasso line has no ground of the page's colour under it: {look}")
    else:
        say(f"ok   [{label}] the lasso shows, {look['contrast']:.1f} to one against the page, on a ground of its own")
    page.mouse.move(*ring[0], steps=2)
    page.mouse.up()
    page.wait_for_timeout(400)
    picked = page.evaluate("() => [...document.querySelectorAll('.lasso')].filter((one) => one.getClientRects().length > 0).length")
    if picked:
        wrong(f"[{label}] the lasso stays on the page after it is let go")
    shot(page, f"lasso-caught-{label}")
    page.keyboard.press("Escape")
def stroke_eraser(page: Page, maker: str) -> None:
    box = made(page, maker, f"rub-{maker}")
    scribble(page, box, 1)
    if page.evaluate(STROKES) != 1:
        wrong(f"[{maker}] the line to rub out was not drawn")
        return
    page.keyboard.press("e")
    x, y = box["x"] + box["width"] / 2, box["y"] + 180
    page.mouse.move(x, y - 30)
    page.mouse.down()
    page.mouse.move(x, y + 30, steps=8)
    page.mouse.up()
    left = page.evaluate(STROKES)
    if left:
        wrong(f"[{maker}] the eraser as it comes cut the line into {left} pieces rather than taking it whole")
    else:
        say(f"ok   [{maker}] the eraser as it comes takes the whole stroke")
    pressed = page.locator('.cluster:visible button[aria-label="Erase"]')
    pressed.click()
    page.wait_for_selector('.rub button[aria-pressed="true"]', timeout=5000)
    on = page.locator('.rub button[aria-pressed="true"]').inner_text()
    if on.strip() != "Stroke":
        wrong(f"[{maker}] the eraser's panel marks {on!r} as chosen, not Stroke")
    page.keyboard.press("Escape")
EDGES = """
() => {
  const shown = [...document.querySelectorAll('.cluster > .bar')].find((one) => one.getClientRects().length > 0)
  const host = shown.closest('.canvas, .pages').getBoundingClientRect()
  const bar = shown.getBoundingClientRect()
  return { left: bar.left - host.left, right: host.right - bar.right, top: bar.top - host.top, bottom: host.bottom - bar.bottom }
}
"""
def docked(page: Page, label: str, dock: str) -> None:
    gaps = page.evaluate(EDGES)
    kept = page.evaluate("() => JSON.parse(localStorage.getItem('orden:pens') ?? '{}').dock ?? 'bottom'")
    if kept != dock:
        wrong(f"[{label}] the bar was taken to the {dock} edge but keeps {kept}")
    elif abs(gaps[dock]) > 1.5:
        wrong(f"[{label}] the bar on the {dock} edge stands {gaps[dock]:.1f} px off it: {gaps}")
    else:
        say(f"ok   [{label}] the bar sits flush on the {dock} edge")
def carry_bar(page: Page, to: tuple[float, float]) -> None:
    grip = page.locator('.cluster:visible [aria-label="Move the bar"]').first
    box = grip.bounding_box()
    assert box
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(*to, steps=12)
    page.mouse.up()
    page.wait_for_timeout(600)
def bar_docks(page: Page, scheme: str) -> None:
    for maker in ("createCanvas", "createPages"):
        label = f"{maker}-{scheme}"
        box = made(page, maker, f"dock-{label}")
        docked(page, label, "bottom")
        clear_of_bar(page, label)
        shot(page, f"bar-bottom-{label}")
        carry_bar(page, (box["x"] + 30, box["y"] + box["height"] / 2))
        docked(page, label, "left")
        shot(page, f"bar-left-{label}")
        carry_bar(page, (box["x"] + box["width"] - 30, box["y"] + box["height"] / 2))
        docked(page, label, "right")
        shot(page, f"bar-right-{label}")
        carry_bar(page, (box["x"] + box["width"] / 2, box["y"] + box["height"] - 30))
        docked(page, label, "bottom")
    clear_of_share(page, scheme)
SHARE_REACHED = """
() => {
  const share = [...document.querySelectorAll('[data-note-head] button')].find((one) => one.textContent.trim() === 'Share')
  const box = share.getBoundingClientRect()
  return share.contains(document.elementFromPoint(box.left + 2, box.top + box.height / 2))
}
"""
def clear_of_share(page: Page, scheme: str) -> None:
    room = page.viewport_size
    assert room
    page.set_viewport_size({"width": 560, "height": room["height"]})
    box = made(page, "createCanvas", f"share-{scheme}")
    carry_bar(page, (box["x"] + box["width"] / 2, box["y"] + 20))
    docked(page, f"narrow-{scheme}", "top")
    shot(page, f"bar-top-narrow-{scheme}")
    if page.evaluate(SHARE_REACHED):
        say(f"ok   [{scheme}] a bar on the top edge of a narrow pane leaves Share in reach")
    else:
        wrong(f"[{scheme}] the bar on the top edge of a narrow pane covers Share")
    carry_bar(page, (box["x"] + box["width"] / 2, box["y"] + box["height"] - 30))
    page.set_viewport_size(room)
KEPT_PAGES = "async () => { await window.ordenApp.workspace.writeNow(); return JSON.parse(window.ordenApp.workspace.active.note.latest).orden?.pages ?? [] }"
def templates(page: Page, scheme: str) -> None:
    made(page, "createPages", f"template-{scheme}")
    page.locator('.cluster:visible button[aria-label="Page"]').first.click()
    page.wait_for_selector(".template", timeout=5000)
    page.locator('.template button[aria-label="Grid"]').click()
    page.locator('.template button[aria-label="Large"]').click()
    page.wait_for_timeout(400)
    shot(page, f"template-{scheme}")
    kept = page.evaluate(KEPT_PAGES)
    if not kept or kept[0].get("pattern") != "grid" or kept[0].get("spacing") != "large":
        wrong(f"[{scheme}] the page did not keep a large grid: {kept}")
    else:
        say(f"ok   [{scheme}] the page keeps the large grid chosen for it")
    ruling = page.evaluate("() => [...document.querySelectorAll('.sheet')].find((one) => one.getClientRects().length > 0)?.style.backgroundImage ?? ''")
    if "29px" not in ruling:
        wrong(f"[{scheme}] the page is not ruled at the large step: {ruling[:120]}")
    page.locator('.template button[aria-label="Blank"]').click()
    page.wait_for_timeout(200)
    if not page.locator('.template button[aria-label="Small"]').is_disabled():
        wrong(f"[{scheme}] a blank page still offers sizes for a ruling it does not have")
    page.locator('.template button[aria-label="Dots"]').click()
    page.locator('.template button[aria-label="Small"]').click()
    page.keyboard.press("Escape")
    page.evaluate("() => window.ordenApp.pages.current.store.addPage()")
    page.wait_for_timeout(400)
    kept = page.evaluate(KEPT_PAGES)
    if len(kept) != 2 or kept[1].get("pattern") != "dots" or kept[1].get("spacing") != "small":
        wrong(f"[{scheme}] a new page does not follow the ruling of the one before: {kept}")
    else:
        say(f"ok   [{scheme}] a new page takes the small dots of the one before")
PEN_COLOUR = "() => { const kept = JSON.parse(localStorage.getItem('orden:pens') ?? '{}'); return kept.pens?.[kept.at ?? 0]?.colour ?? null }"
def open_picker(page: Page) -> None:
    page.locator('.cluster:visible button[aria-label="Colour"]').first.click()
    page.locator('.cluster:visible button[aria-label="Another colour"]').first.click()
    page.wait_for_selector(".cluster .picker", timeout=5000)
    page.wait_for_timeout(300)
def colour_picker(page: Page, scheme: str) -> None:
    made(page, "createCanvas", f"colour-{scheme}")
    open_picker(page)
    if page.locator('input[type="color"]').count():
        wrong(f"[{scheme}] the system colour picker is still offered")
    area = page.locator(".cluster .picker .area").first.bounding_box()
    hue = page.locator(".cluster .picker .hue").first.bounding_box()
    assert area and hue
    page.mouse.click(hue["x"] + hue["width"] * 0.33, hue["y"] + hue["height"] / 2)
    page.mouse.move(area["x"] + 4, area["y"] + 4)
    page.mouse.down()
    page.mouse.move(area["x"] + area["width"] - 2, area["y"] + 2, steps=6)
    page.mouse.up()
    page.wait_for_timeout(300)
    shot(page, f"colour-picker-{scheme}")
    colour = page.evaluate(PEN_COLOUR)
    green = colour and colour.startswith("#") and len(colour) == 7 and [int(colour[at : at + 2], 16) for at in (1, 3, 5)]
    if not green or green[1] < 220 or green[0] > 40 or green[2] > 40:
        wrong(f"[{scheme}] the pen did not take the green picked for it: {colour}")
    else:
        say(f"ok   [{scheme}] the pen takes the colour picked with Orden's picker: {colour}")
    page.locator('.cluster .picker input[aria-label="Hex"]').select_text()
    page.keyboard.type("#e0895c")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    if page.evaluate(PEN_COLOUR) != "#e0895c":
        wrong(f"[{scheme}] a hex typed into the picker did not reach the pen: {page.evaluate(PEN_COLOUR)}")
    page.keyboard.press("Escape")
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
TABLET_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36"
)
ANDROID = """
window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: 'android', family: 'unix', os_type: 'android', version: '15.0.0', arch: 'aarch64', exe_extension: '', eol: '\\n' };
localStorage.setItem('orden:pen-seen', 'yes');
localStorage.setItem('orden:finger-draws', 'yes');
"""
UNDER_BAR = """
() => {
  const shown = (one) => { const box = one.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(one).opacity !== '0' }
  const bar = [...document.querySelectorAll('.cluster > .bar')].find(shown)
  if (!bar) return ['no bar']
  const held = bar.getBoundingClientRect()
  return [...document.querySelectorAll('[data-region="status"] > *, [data-region="status"] footer > *, .notices > *, .fab')]
    .filter(shown)
    .filter((one) => { const box = one.getBoundingClientRect(); return box.left < held.right && box.right > held.left && box.top < held.bottom && box.bottom > held.top })
    .map((one) => `${one.className || one.tagName} "${one.textContent.trim().slice(0, 20)}"`)
}
"""
def clear_of_bar(page: Page, label: str) -> None:
    under = page.evaluate(UNDER_BAR)
    if under:
        wrong(f"[{label}] these sit on the pen bar: {under}")
    else:
        say(f"ok   [{label}] nothing at the bottom of the screen sits on the pen bar")
def on_device(browser: Browser, device: str, scheme: str) -> None:
    tablet = device == "tablet"
    context = browser.new_context(
        viewport={"width": 1180, "height": 820} if tablet else {"width": 412, "height": 900},
        user_agent=TABLET_AGENT if tablet else PHONE_AGENT,
        color_scheme=scheme,
        has_touch=True,
        is_mobile=True,
        device_scale_factor=2,
    )
    context.add_init_script(ANDROID)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[{device}-{scheme}] page error: {error}"))
    DRIVE.open(page)
    page.evaluate(WARM_NIGHT)
    made(page, "createPages", f"{device}-{scheme}")
    page.locator('.cluster:visible button[aria-label="Page"]').first.click()
    page.wait_for_selector(".template", timeout=5000)
    page.locator('.template button[aria-label="Lines"]').first.click()
    page.wait_for_timeout(400)
    docked(page, f"{device}-{scheme}", "bottom")
    shot(page, f"device-template-{device}-{scheme}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    clear_of_bar(page, f"{device}-{scheme}")
    shot(page, f"device-bottom-{device}-{scheme}")
    open_picker(page)
    shot(page, f"device-colour-picker-{device}-{scheme}")
    page.keyboard.press("Escape")
    page.evaluate("() => { const pens = JSON.parse(localStorage.getItem('orden:pens') ?? '{}'); localStorage.setItem('orden:pens', JSON.stringify({ ...pens, dock: 'left' })) }")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    page.evaluate(WARM_NIGHT)
    box = made(page, "createCanvas", f"{device}-{scheme}-left")
    docked(page, f"{device}-{scheme}", "left")
    scribble(page, box)
    page.keyboard.press("q")
    reach = min(170, box["width"] / 2 - 70)
    cx, cy = box["x"] + box["width"] / 2 + 30, box["y"] + 220
    page.mouse.move(cx - reach, cy)
    page.mouse.down()
    for at in range(1, 20):
        angle = at / 20 * 2 * math.pi
        page.mouse.move(cx - reach * math.cos(angle), cy - 90 * math.sin(angle), steps=2)
    if not page.evaluate(LASSO_LOOK):
        wrong(f"[{device}-{scheme}] a lasso being drawn beside a bar on the left shows nothing")
    shot(page, f"device-lasso-left-{device}-{scheme}")
    page.mouse.up()
    context.close()
def drive(browser: Browser) -> None:
    for scheme in ("dark", "light"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 820}, color_scheme=scheme)
        DRIVE.open(page)
        page.evaluate(WARM_NIGHT)
        lasso_seen(page, "createCanvas", f"canvas-{scheme}")
        lasso_seen(page, "createPages", f"pages-{scheme}")
        bar_docks(page, scheme)
        templates(page, scheme)
        colour_picker(page, scheme)
        if scheme == "dark":
            stroke_eraser(page, "createCanvas")
            stroke_eraser(page, "createPages")
        page.context.close()
        for device in ("tablet", "phone"):
            on_device(browser, device, scheme)
raise SystemExit(DRIVE.run(drive, "the lasso shows in every theme, the bar docks flush to any edge with a mouse, a page takes a ruling of any size, colours come from Orden's own picker, and the eraser takes whole strokes as it comes"))
