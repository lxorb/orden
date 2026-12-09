from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PANES = ("general", "editor", "appearance", "ai")
SIGNED_IN = ("sync", "account", "ai")
OFF_CENTRE = 0.75
GAP_SPREAD = 0.5
OUTSIDE = 0.5
KINDS = {"orden-hint": "?", "orden-outward": "arrow"}
MEASURE = """
(kinds) => {
  const canvas = document.createElement('canvas').getContext('2d')
  const rows = []
  for (const mark of document.querySelectorAll('[role="region"][aria-label="Settings"] .orden-mark')) {
    const svg = mark.querySelector('svg')
    const drawn = svg?.getBoundingClientRect()
    if (!drawn || !drawn.width) continue
    const walker = document.createTreeWalker(mark.parentElement, NodeFilter.SHOW_TEXT)
    let words = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (mark.contains(node)) break
      if (node.textContent.replace(/[\\s\\u2060]/g, '')) words = node
    }
    if (!words) continue
    const end = words.textContent.replace(/[\\s\\u2060]+$/, '').length
    const range = document.createRange()
    range.setStart(words, end - 1)
    range.setEnd(words, end)
    const last = [...range.getClientRects()].filter((one) => one.width).pop()
    if (!last) continue
    const style = getComputedStyle(words.parentElement)
    canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const x = canvas.measureText('x')
    const baseline = last.top + x.fontBoundingBoxAscent
    const middle = baseline - x.actualBoundingBoxAscent / 2
    const centre = drawn.top + drawn.height / 2
    range.selectNodeContents(words)
    const line = [...range.getClientRects()].filter((one) => one.width && centre > one.top && centre < one.bottom)
    const gap = !line.length ? NaN : drawn.left - Math.max(...line.map((one) => one.right))
    const box = mark.parentElement.getBoundingClientRect()
    const outside = drawn.right - box.right
    let before = mark.previousSibling
    while (before?.nodeType === Node.COMMENT_NODE) before = before.previousSibling
    const glued = mark.firstChild?.nodeType === Node.TEXT_NODE && mark.firstChild.textContent === '\\u2060'
      && before === words && !/\\s$/.test(words.textContent)
    rows.push({
      kind: Object.entries(kinds).find(([name]) => mark.classList.contains(name))?.[1] ?? mark.className,
      label: words.textContent.trim().slice(-24),
      size: parseFloat(style.fontSize),
      off: centre - middle,
      gap,
      sameLine: centre > last.top && centre < last.bottom,
      outside,
      glued,
    })
  }
  return rows
}
"""
TARGETS = """
() => {
  const region = document.querySelector('[role="region"][aria-label="Settings"]')
  const taps = [...region.querySelectorAll('button, input, select, textarea, a[href], [role=switch], [role=slider]')]
    .filter((one) => one.getClientRects().length)
  return taps.filter((one) => one.closest('.orden-hint')).flatMap((hint) => {
    const box = hint.getBoundingClientRect()
    const name = hint.getAttribute('aria-label').slice(0, 30)
    const small = box.width < 47.5 || box.height < 47.5 ? [`"${name}" is ${box.width} by ${box.height}`] : []
    const under = taps.filter((one) => {
      if (one === hint || one.contains(hint)) return false
      const other = one.getBoundingClientRect()
      return Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1
        && Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1
    })
    return [...small, ...under.map((one) => `"${name}" lies on ${one.tagName} "${one.getAttribute('aria-label') ?? one.textContent.trim().slice(0, 30)}"`)]
  })
}
"""
LOOKS = (
    (None, None),
    (11, None),
    (17, None),
    (22, None),
    (None, "Liberation Sans"),
    (None, "Bitstream Charter"),
    (None, "WenQuanYi Zen Hei"),
    (None, "Loma"),
    (22, "Loma"),
)
def styled(page: Page, size: int | None, face: str | None) -> None:
    page.evaluate(
        """([size, face]) => {
          let style = document.getElementById('help-mark-look')
          if (!style) {
            style = document.createElement('style')
            style.id = 'help-mark-look'
            document.head.append(style)
          }
          style.textContent = '.orden-setting, .orden-setting *, :has(> .orden-mark), :has(> .orden-mark) * {' +
            (size ? `font-size: ${size}px !important;` : '') +
            (face ? `font-family: '${face}' !important;` : '') + '}'
        }""",
        [size, face],
    )
def check(page: Page, where: str, kinds: tuple[str, ...] = ("?",)) -> int:
    rows = page.evaluate(MEASURE, KINDS)
    for kind in kinds:
        if not any(one["kind"] == kind for one in rows):
            wrong(f"{where}: no {kind} to measure")
    if not rows:
        return 0
    worst = max(rows, key=lambda one: abs(one["off"]))
    say(
        f"{where}: {len(rows)} marks, worst {worst['off']:+.2f}px off the x-height on "
        f"the {worst['kind']} after {worst['label']!r} at {worst['size']}px"
    )
    for one in rows:
        mark = f"the {one['kind']} after {one['label']!r}"
        if abs(one["off"]) > OFF_CENTRE:
            wrong(f"{where}: {mark} stands {one['off']:+.2f}px off the middle of the x-height")
        if not one["sameLine"]:
            wrong(f"{where}: {mark} is not on the line of the last word")
        if one["outside"] > OUTSIDE:
            wrong(f"{where}: {mark} stands {one['outside']:.2f}px out of the box of its words")
        if not one["glued"]:
            wrong(f"{where}: {mark} is not joined to the last word")
    for kind in sorted({one["kind"] for one in rows}):
        gaps = [one["gap"] for one in rows if one["kind"] == kind and one["sameLine"]] or [0.0]
        say(f"{where}: {kind} gaps {min(gaps):.2f}-{max(gaps):.2f}px")
        if max(gaps) - min(gaps) > GAP_SPREAD:
            wrong(f"{where}: the gap before the {kind} runs from {min(gaps):.2f} to {max(gaps):.2f}px")
    return len(rows)
def panes(page: Page, tag: str, sections: tuple[str, ...], arrows: tuple[str, ...] = ()) -> None:
    counted = 0
    for section in sections:
        page.evaluate("(id) => window.ordenApp.settings.show(id)", section)
        page.wait_for_timeout(500)
        if tag == "touch":
            for one in page.evaluate(TARGETS):
                wrong(f"[{tag}] {section}: the hint {one}")
        kinds = ("?", "arrow") if section in arrows else ("?",)
        for size, face in LOOKS:
            styled(page, size, face)
            page.wait_for_timeout(50)
            counted += check(page, f"[{tag}] {section} @{size or 'own'} {face or 'own face'}", kinds)
        styled(page, None, None)
        if section in ("general", *arrows) or tag == "touch":
            shot(page, f"{tag}-{section}")
    if counted < 6 * len(sections):
        wrong(f"[{tag}] only {counted} marks were measured")
WIDTHS = (60, 80, 110, 144, 177, 210, 250, 300)
def wrapped(page: Page, tag: str, section: str, kinds: tuple[str, ...]) -> None:
    page.evaluate("(id) => window.ordenApp.settings.show(id)", section)
    page.wait_for_timeout(500)
    for width in WIDTHS:
        tall = page.evaluate(
            """(width) => {
              const style = document.getElementById('help-mark-wrap') ?? document.createElement('style')
              style.id = 'help-mark-wrap'
              style.textContent = `[role="region"][aria-label="Settings"] .orden-setting .name { flex: none !important;
                inline-size: ${width}px !important; min-inline-size: 0 !important }
                [role="region"][aria-label="Settings"] :is(.hint.caption, .steps .link) {
                  max-inline-size: ${Math.max(width, 110)}px !important }`
              document.head.append(style)
              return Math.max(...[...document.querySelectorAll('[role="region"][aria-label="Settings"] .orden-mark')]
                .map((mark) => mark.parentElement.getBoundingClientRect().height))
            }""",
            width,
        )
        say(f"[{tag}] {section} squeezed to {width}px, the tallest words {tall:.0f}px tall")
        check(page, f"[{tag}] {section} wrapped at {width}px", kinds)
        shot(page, f"{tag}-{section}-wrapped-{width}")
    page.evaluate("() => document.getElementById('help-mark-wrap')?.remove()")
def look(browser: Browser, tag: str, scale: int = 1, touch: bool = False, scheme: str = "light") -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 860}, device_scale_factor=scale)
    page.context.add_init_script("localStorage.setItem('orden:access-choice', 'claude')")
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    if touch:
        page.evaluate("() => document.documentElement.toggleAttribute('data-touch', true)")
    page.evaluate("() => window.ordenApp.settings.show('general')")
    wait_for(page, "() => !!document.querySelector('[role=\"region\"][aria-label=\"Settings\"] .explain')", "the settings")
    panes(page, tag, PANES)
    wrapped(page, tag, "general", ("?",))
    page.evaluate("() => { window.ordenApp.account.user = { id: 'u1', email: 'wren@example.com', name: 'Wren' } }")
    panes(page, tag, SIGNED_IN, ("ai",))
    wrapped(page, tag, "ai", ("?", "arrow"))
    page.context.close()
def drive(browser: Browser) -> None:
    look(browser, "light")
    look(browser, "dark", scheme="dark")
    look(browser, "hidpi", scale=2)
    look(browser, "touch", touch=True)
raise SystemExit(DRIVE.run(drive, "every mark sits on the middle of the letters of the words it follows"))
