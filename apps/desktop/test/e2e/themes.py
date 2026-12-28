import io
import json
import re
from typing import Any
from PIL import Image, ImageDraw
import harness
import kit
from harness import Drive
from look_kit import SETTINGS, THEMES, command, sides, still

DRIVE = Drive(__file__, known={", code: words too faint": "tokens.css gives the light scheme the syntax colours of the dark one"})
NOTE = (
    "# Under a theme\n\nOrdinary words, *some* of them `marked up`, with a [link](https://example.com).\n\n"
    "> A quote.\n\n- [ ] One task\n"
)
CODE = "# Some code\n\nWords first.\n\n```js\nconst answer = 41 + 'one' // a comment\nclass Heron {}\n```\n"
SCHEMES = ("light", "dark")
EACH = ("default", "graphite", "contrast", "glass", "wallpaper")
KEPT = "() => [window.ordenApp.theme.id, localStorage.getItem('orden:theme')]"
WORDS = """
() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  const rgba = (colour) => {
    pen.clearRect(0, 0, 1, 1)
    pen.fillStyle = colour
    pen.fillRect(0, 0, 1, 1)
    return [...pen.getImageData(0, 0, 1, 1).data]
  }
  const found = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const host = node.parentElement
    if (!node.textContent.trim() || host.closest('[aria-hidden=true], :disabled, [aria-disabled=true], [inert], svg, style, script')) continue
    if (!host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const box = [...range.getClientRects()].find((one) => one.width > 3 && one.height > 3)
    if (!box || !host.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) continue
    const style = getComputedStyle(host)
    let fade = 1
    for (let a = host; a; a = a.parentElement) fade *= Number(getComputedStyle(a).opacity)
    const [r, g, b, alpha] = rgba(style.color)
    const size = parseFloat(style.fontSize)
    found.push({
      words: node.textContent.trim().slice(0, 30),
      box: [Math.max(0, box.left), Math.max(0, box.top), Math.min(innerWidth, box.right), Math.min(innerHeight, box.bottom)].map(Math.round),
      ink: [r, g, b], alpha: (alpha / 255) * fade,
      large: size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700),
    })
  }
  return found
}
"""
WORDLESS = """
*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important;
  text-shadow: none !important; caret-color: transparent !important; transition: none !important; }
svg, img { visibility: hidden !important; }
"""
def luminance(rgb: Any) -> float:
    r, g, b = ((c / 255 / 12.92) if c <= 10.3 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
def ratio(one: Any, two: Any) -> float:
    low, high = sorted((luminance(one), luminance(two)))
    return (high + 0.05) / (low + 0.05)
def worst(ground: Image.Image, ink: list[int], alpha: float) -> float:
    seen = []
    for count, under in ground.getcolors(ground.width * ground.height) or []:
        laid = [ink[at] * alpha + under[at] * (1 - alpha) for at in range(3)]
        seen.append((ratio(laid, under), count))
    left = 0.05 * ground.width * ground.height
    for found, count in sorted(seen):
        left -= count
        if left <= 0:
            return found
    return 21.0
def readable(page: Any, where: str, floor: float = 4.5) -> None:
    for _ in range(20):
        still(page)
        words = page.evaluate(WORDS)
        bare = page.add_style_tag(content=WORDLESS)
        picture = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        bare.evaluate("(one) => one.remove()")
        if page.evaluate(WORDS) == words:
            break
    else:
        DRIVE.wrong(f"{where}: the words never came to rest")
    DRIVE.check(len(words) > 5, f"{where}: only {len(words)} words to read")
    faint = {}
    for one in words:
        left, top, right, bottom = one["box"]
        if right - left < 2 or bottom - top < 2:
            continue
        found = worst(picture.crop((left, top, right, bottom)), one["ink"], one["alpha"])
        if found < (floor * 2 / 3 if one["large"] else floor) - 0.05:
            faint[one["words"]] = round(found, 2)
    if faint:
        DRIVE.wrong(f"{where}: words too faint to read, under {floor}:1: {faint}")
        DRIVE.shot(page, re.sub(r"\W+", "-", where))
def wear(page: Any, theme: str) -> None:
    page.evaluate("(theme) => window.ordenApp.theme.select(theme)", theme)
    DRIVE.wait_for(page, f"window.ordenApp.theme.id === {theme!r}", f"the {theme} theme")
def dressed(browser: Any, scheme: str) -> Any:
    page = DRIVE.page(browser, viewport={"width": 1240, "height": 800}, color_scheme=scheme, reduced_motion="reduce")
    DRIVE.open(page)
    page.evaluate("(scheme) => window.ordenApp.theme.setScheme(scheme)", scheme)
    DRIVE.seed(page, NOTE, CODE)
    DRIVE.open_note(page, "Under a theme")
    sides(page, "tree")
    return page
@DRIVE.part(bare=True)
def every_theme_reads(browser: Any) -> None:
    for scheme in SCHEMES:
        page = dressed(browser, scheme)
        for theme in EACH:
            wear(page, theme)
            floor = 7 if theme == "contrast" else 4.5
            readable(page, f"{theme}, {scheme}, a note", floor)
            page.evaluate("() => window.ordenApp.settings.show('appearance')")
            page.wait_for_selector(f"{SETTINGS} .body")
            readable(page, f"{theme}, {scheme}, the settings", floor)
            page.evaluate("() => (window.ordenApp.settings.open = false)")
        page.context.close()
@DRIVE.part(bare=True)
def code_reads_in_every_theme(browser: Any) -> None:
    for scheme in SCHEMES:
        page = dressed(browser, scheme)
        DRIVE.open_note(page, "Some code")
        for theme in EACH:
            wear(page, theme)
            readable(page, f"{theme}, {scheme}, code")
        page.context.close()
def picture(sky: tuple[int, int, int], spots: tuple[int, int, int]) -> bytes:
    drawn = Image.new("RGB", (1600, 1000), sky)
    pen = ImageDraw.Draw(drawn)
    for at in range(24):
        x, y, r = at * 397 % 1600, at * 251 % 1000, 40 + at * 7
        pen.ellipse((x - r, y - r, x + r, y + r), fill=spots)
    out = io.BytesIO()
    drawn.save(out, "PNG")
    return out.getvalue()
@DRIVE.part(bare=True)
def a_picture_behind(browser: Any) -> None:
    thumb = f"{SETTINGS} button[aria-label^='Choose a picture']"
    for scheme in SCHEMES:
        page = dressed(browser, scheme)
        wear(page, "wallpaper")
        for name, sky, spots in (("bright", (150, 215, 255), (255, 255, 255)), ("dark", (4, 6, 20), (255, 255, 255))):
            page.evaluate("() => window.ordenApp.settings.show('appearance')")
            with page.expect_file_chooser() as asked:
                page.locator(thumb).first.click()
            before = page.locator(thumb).first.evaluate("(one) => one.style.backgroundImage")
            asked.value.set_files({"name": f"{name}.png", "mimeType": "image/png", "buffer": picture(sky, spots)})
            page.wait_for_function(
                "([thumb, before]) => { const now = document.querySelector(thumb)?.style.backgroundImage; return now && now !== before }",
                arg=[thumb, before],
            )
            page.evaluate("() => (window.ordenApp.settings.open = false)")
            readable(page, f"a {name} picture, {scheme}")
        page.reload()
        DRIVE.ready(page)
        page.evaluate("() => window.ordenApp.settings.show('appearance')")
        DRIVE.wait_for(page, f"document.querySelector({json.dumps(thumb)})?.style.backgroundImage", "the picture after a reload")
        DRIVE.check(page.evaluate(KEPT)[0] == "wallpaper", "the wallpaper did not outlive a reload")
        page.context.close()
SITES = {"white": ("#ffffff", "#111111"), "black": ("#0f0f0f", "#ffffff"), "red": ("#d32f2f", "#ffffff"), "yellow": ("#ffeb3b", "#111111")}
@DRIVE.answers
def sites(request: harness.Files) -> bool:
    name = request.path.split("?")[0].removeprefix("/site-").removesuffix(".html")
    if name not in SITES:
        return False
    ground, ink = SITES[name]
    return request.reply(
        f"<!doctype html><title>{name}</title><meta name=theme-color content='{ground}'>"
        f"<body style='background:{ground};color:{ink}'><h1>{name}</h1>"
    )
@DRIVE.part(bare=True)
def glass_over_a_site(browser: Any) -> None:
    for scheme in SCHEMES:
        page = dressed(browser, scheme)
        wear(page, "glass")
        for name in SITES:
            page.evaluate("(address) => window.ordenApp.workspace.openPage(address)", f"{DRIVE.origin}/site-{name}.html")
            page.locator(".web:visible .card .orden-button", has_text="Show it here").click()
            page.wait_for_selector(".webbar.grounded:visible")
            readable(page, f"glass over a {name} site, {scheme}")
        page.context.close()
@DRIVE.part(**kit.DESK, color_scheme="dark")
def the_picker(page: Any) -> None:
    def opened() -> None:
        page.locator("[data-region=foot] [aria-haspopup=menu]").click()
        page.get_by_role("menuitem", name="Themes").click()
        page.wait_for_selector(THEMES)
        still(page)
    def worn(theme: str, what: str, kept: str = "default") -> None:
        still(page)
        now = page.evaluate(KEPT)
        DRIVE.check(now == [theme, kept], f"{what}: wears and keeps {now}, not {[theme, kept]}")
    def gone(what: str) -> None:
        page.wait_for_selector(THEMES, state="detached")
        worn("default", what)
    card = page.locator(f"{THEMES} [role=option]")
    sides(page, "tree")
    opened()
    card.filter(has_text="Contrast").hover()
    worn("contrast", "pointing at a theme")
    page.mouse.move(1200, 120)
    worn("default", "pointing away")
    page.keyboard.press("ArrowRight")
    worn("contrast", "an arrow")
    page.keyboard.press("Escape")
    gone("Escape")
    opened()
    card.filter(has_text="Graphite").hover()
    page.mouse.click(1100, 400)
    gone("a press outside")
    opened()
    page.locator(f"{THEMES} [aria-label=Light]").click()
    card.filter(has_text="Contrast").click()
    page.wait_for_selector(THEMES, state="detached")
    worn("contrast", "a click", "contrast")
    command(page, "Switch theme")
    page.wait_for_selector(THEMES)
    page.keyboard.type("gra")
    worn("graphite", "typing a name", "contrast")
    page.keyboard.press("Enter")
    page.wait_for_selector(THEMES, state="detached")
    page.reload()
    DRIVE.ready(page)
    worn("graphite", "a reload", "graphite")
    DRIVE.check(page.evaluate("() => document.documentElement.dataset.theme") == "light", "the light side was not kept")
@DRIVE.part(bare=True)
def a_system_that_asks_for_contrast(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.DESK, contrast="more")
    DRIVE.open(page)
    page.wait_for_selector(f"{SETTINGS} .body h2:text-is('Appearance')")
    DRIVE.check(page.evaluate(KEPT) == ["contrast", "contrast"], "a system asking for contrast did not get the contrast theme")
    wear(page, "default")
    page.reload()
    DRIVE.ready(page)
    still(page)
    DRIVE.check(page.evaluate(KEPT)[0] == "default", "the contrast theme is put back over the reader's choice")
raise SystemExit(DRIVE.play("a theme is tried, kept and readable everywhere, over pictures and sites too"))
