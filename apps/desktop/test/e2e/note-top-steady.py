import json
from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
SECTION = (
    "### Definition (Parametrisierung {n})\n\n"
    "Unter einer **Parametrisierung** verstehen wir eine Beschreibung einer Kurve als Funktion in einer oder"
    " mehreren Variablen, den **Parameter(n)**.\n\n"
    "### Definition (Geschwindigkeit {n})\n\n"
    "Es sei $t \\in [a, b] \\mapsto x(t) \\in \\mathbb{{R}}^n$ eine stetig differenzierbare Abbildung. Die"
    " **(momentane) Geschwindigkeit** ist dann gegeben durch\n\n"
    "$$\nv(t) := \\frac{{dx(t)}}{{dt}} = x'(t) = \\begin{{pmatrix}} x_1'(t) \\\\ x_2'(t) \\\\ \\vdots \\\\ x_n'(t)"
    " \\end{{pmatrix}}.\n$$\n\n"
    "### Bemerkung {n}\n\n"
    "Ist $v(t) \\neq 0$, so zeigt $v(t)$ in Richtung der Bewegung und ist tangential zur Bahn.\n\n"
    "> [!note]- Beweis (nicht auf den Slides)\n> Es gilt $\\|v(t)\\| = \\sqrt{{v_1^2 + v_2^2}}$.\n\n"
)
BODY = "# XI Mehrdimensionale Analysis: Vektoranalysis Teil 1\n\n" + "".join(SECTION.format(n=n) for n in range(1, 13))
NOTES = {
    "Grundlagen11": "# Grundlagen11\n\n" + BODY,
    "Grundlagen12": "---\ntags: [analysis]\n---\n\n# Grundlagen12\n\n" + BODY,
}
BOX = "(document.querySelector('article.orden-write')?.closest('.scroller') ?? window.orden.scrollDOM)"
WRITES = """
() => {
  if (window.__writes) return
  const log = (window.__writes = [])
  const own = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get() { return own.get.call(this) },
    set(value) {
      if (this.classList && (this.classList.contains('cm-scroller') || this.classList.contains('orden-host'))) {
        const where = (new Error().stack || '').split('\\n').slice(2, 7).map((one) => one.trim()).join(' <- ')
        log.push({ value: Math.round(value), from: Math.round(own.get.call(this)), where })
      }
      own.set.call(this, value)
    },
  })
}
"""
LOOKS = """(ms) => new Promise((done) => {
  const seen = []
  const start = performance.now()
  const scroller = """ + BOX + """
  const words = () => {
    const walker = document.createTreeWalker(scroller, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.data.includes('Unter einer')) return node.parentElement
    }
    return null
  }
  const look = () => {
    const box = scroller.getBoundingClientRect().top
    const head = scroller.querySelector('.orden-note-head')
    const first = words()
    const now = [
      Math.round(scroller.scrollTop),
      head ? Math.round(head.getBoundingClientRect().height) : -1,
      first ? Math.round(first.getBoundingClientRect().top - box) : -1,
    ]
    const last = seen[seen.length - 1]
    if (!last || last.slice(1).join() !== now.join()) seen.push([Math.round(performance.now() - start), ...now])
    if (performance.now() - start < ms) requestAnimationFrame(look)
    else done(seen)
  }
  look()
})"""
def top(page: Page) -> float:
    return float(page.evaluate(f"() => {BOX}.scrollTop"))
def writes(page: Page) -> list[object]:
    return list(page.evaluate("() => (window.__writes || []).splice(0)"))
def watch(page: Page, phase: str, ms: int) -> None:
    writes(page)
    samples = page.evaluate(LOOKS, ms)
    moved = writes(page)
    if top(page) > 0.5 or any(one[1] > 0 for one in samples):
        wrong(f"{phase}: the note left the very top: [t, scrollTop, head, first words] {samples} {json.dumps(moved)}")
    shown = {one[3] for one in samples if one[3] >= 0}
    if len(shown) > 1:
        wrong(f"{phase}: the words moved while the note sat at the top: {samples} {json.dumps(moved)}")
    if any(one[2] == 0 for one in samples):
        wrong(f"{phase}: the head was drawn empty: {samples}")
def middle(page: Page) -> None:
    box = page.evaluate(
        f"() => {{ const r = {BOX}.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }}"
    )
    page.mouse.move(box[0], box[1])
def to_top(page: Page, phase: str) -> None:
    middle(page)
    heights: list[int] = []
    for _ in range(400):
        page.mouse.wheel(0, -60)
        page.wait_for_timeout(16)
        heights.append(page.evaluate(f"() => {BOX}.querySelector('.orden-note-head')?.offsetHeight ?? -1"))
        if top(page) <= 0:
            break
    if 0 in heights:
        wrong(f"{phase}: the head came back into view empty")
    page.wait_for_timeout(30)
def far_down(page: Page) -> None:
    middle(page)
    for _ in range(40):
        page.mouse.wheel(0, 300)
        page.wait_for_timeout(16)
    page.wait_for_timeout(400)
def pressed_below(page: Page) -> None:
    box = page.evaluate(
        "() => { const r = window.orden.scrollDOM.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 80] }"
    )
    page.mouse.click(box[0], box[1])
    page.wait_for_timeout(200)
def one_note(page: Page, engine: str, name: str) -> None:
    DRIVE.open_note(page, name)
    wait_for(page, "window.orden?.scrollDOM.clientHeight > 0", "the note")
    wait_for(page, "document.querySelector('.orden-note-head [data-title]')", "the head")
    if name == "Grundlagen11" and not page.evaluate("() => window.orden.state.doc.toString().startsWith('# XI')"):
        wrong("Grundlagen11 does not start with its heading")
    page.wait_for_timeout(500)
    page.evaluate(WRITES)
    watch(page, f"{engine} {name} opened", 3000)
    for depth in (145, 600, 3000):
        middle(page)
        page.mouse.wheel(0, depth)
        page.wait_for_timeout(400)
        to_top(page, f"{engine} {name} down {depth}")
        watch(page, f"{engine} {name} down {depth} and wheeled back", 3000)
    pressed_below(page)
    to_top(page, f"{engine} {name} caret below")
    watch(page, f"{engine} {name} caret below, wheeled to the top", 3000)
    far_down(page)
    pressed_below(page)
    page.keyboard.press("Control+Home")
    page.wait_for_timeout(300)
    watch(page, f"{engine} {name} Ctrl+Home", 3000)
    pressed_below(page)
    page.keyboard.press("PageDown")
    page.wait_for_timeout(300)
    for _ in range(6):
        page.keyboard.press("PageUp")
        page.wait_for_timeout(120)
    page.wait_for_timeout(300)
    watch(page, f"{engine} {name} PageUp to the top", 3000)
    DRIVE.shot(page, f"{engine}-{name}")
    DRIVE.reading(page)
    wait_for(page, f"{BOX}.querySelector('.orden-note-head [data-title]')", "the head in reading mode")
    page.wait_for_timeout(500)
    watch(page, f"{engine} {name} reading opened", 3000)
    for depth in (145, 600, 3000):
        middle(page)
        page.mouse.wheel(0, depth)
        page.wait_for_timeout(400)
        to_top(page, f"{engine} {name} reading down {depth}")
        watch(page, f"{engine} {name} reading down {depth} and wheeled back", 3000)
    page.evaluate(
        """() => {
          const note = window.ordenApp.workspace.active.note
          const text = note.live.text.toString()
          note.replace(text + '\\nWritten elsewhere.\\n', false)
        }"""
    )
    watch(page, f"{engine} {name} reading, a change from elsewhere", 3000)
    DRIVE.shot(page, f"{engine}-{name}-reading")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    wait_for(page, "window.orden?.scrollDOM.clientHeight > 0 && !document.querySelector('article.orden-write')", "editing again")
def drive(browser: Browser, engine: str, origin: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1600, "height": 1040})
    DRIVE.open(page, origin=origin)
    DRIVE.seed(page, *NOTES.values())
    page.evaluate(
        """async (body) => {
          const ws = window.ordenApp.workspace
          const path = ws.notes.find((one) => one.name.startsWith('Grundlagen11')).path
          await ws.writeNoteText(path, (await ws.noteText(path)) ?? '', body)
        }""",
        BODY,
    )
    for name in NOTES:
        one_note(page, engine, name)
    page.close()
def main() -> int:
    with DRIVE.session(playwright=True) as play:
        for engine in ("chrome", "webkit"):
            say(f"-- {engine} --")
            if engine == "chrome":
                browser = DRIVE.browser(play)
                origin = DRIVE.origin
            else:
                browser = harness.answering(play.webkit.launch())
                origin = DRIVE.server.origin("127.0.0.1") if DRIVE.server else DRIVE.origin
            try:
                drive(browser, engine, origin)
            finally:
                browser.close()
    return DRIVE.verdict("a note at its very top stays there, and going to the start shows the head")
raise SystemExit(main())
