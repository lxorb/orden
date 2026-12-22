from playwright.sync_api import TimeoutError as PlaywrightTimeout
from harness import Drive, choose_kind

DRIVE = Drive(__file__)
say, wrong = DRIVE.say, DRIVE.wrong
failures = DRIVE.failures
SHOTS = DRIVE.shots
DESKTOP_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36"
)
PHONE_AGENT = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15"
    " (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
)
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  const text = '# Kestrel notes\\n\\nA kestrel hangs on the wind above the field.'
  const path = await ws.noteFrom(text, undefined)
  if (path) await ws.writeNoteText(path, (await ws.noteText(path)) ?? '', text)
  const first = ws.files.find((one) => one.name.startsWith('Kestrel'))
  if (first) await ws.openEntry(first.path, { activate: true })
  return ws.files.length
}
"""
STATE = """
() => {
  const ws = window.ordenApp.workspace
  return {
    tabs: ws.tabs.map((one) => ({ kind: one.kind, path: one.path, shown: one.shown })),
    files: ws.files.map((one) => one.name),
    active: ws.active ? { kind: ws.active.kind, path: ws.active.path } : null,
  }
}
"""
DOTTED = """
() => {
  const id = window.ordenApp.workspace.active?.id
  return !!document.querySelector(`[data-tab="${id}"] .orden-unsaved`)
}
"""
LINE = """
() => {
  const view = window.ordenApp.views.of(window.ordenApp.workspace.panes.focusedId)
  if (!view) return ''
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  return line.text.slice(0, 40)
}
"""
FIELD = """
() => {
  const input = document.querySelector('.palette input')
  return input ? { value: input.value, caret: input.selectionStart } : null
}
"""
NEW_TAB = """
() => {
  const ws = window.ordenApp.workspace
  const tab = ws.active
  const pane = document.querySelector(`[data-pane="${ws.panes.focusedId}"]`)
  const here = pane?.querySelector('[data-new-here]')
  const at = document.activeElement
  return {
    newTab: !!tab && ws.isNewTab(tab),
    address: at?.getAttribute('aria-label') === 'Address',
    picked: !!here?.querySelector('.quarter.open, .option.picked'),
    quarters: here
      ? [...here.querySelectorAll('[data-slot]')].map((one) =>
          [...one.querySelectorAll('[data-kind]')].map((option) => option.getAttribute('aria-label')),
        )
      : [],
    letters: here ? [...here.querySelectorAll('[data-kind]')].map((one) => one.getAttribute('aria-keyshortcuts')) : [],
    menu: !!document.querySelector('.menu'),
  }
}
"""
CALLED = """
() => {
  const id = window.ordenApp.workspace.active?.id
  const label = document.querySelector(`[data-tab="${id}"] .label`)?.textContent.trim()
  return { label, title: document.title.split(' - ')[0] }
}
"""
HERE = """
() => {
  const here = document.querySelector('[data-new-here]')
  const at = document.activeElement
  return {
    kinds: here ? [...here.querySelectorAll('[data-kind]')].map((one) => one.getAttribute('aria-label')) : [],
    keys: !!at?.matches('[data-new-here]'),
    middle: !!here?.querySelector('.sun button'),
    told: document.getElementById(here?.getAttribute('aria-activedescendant'))?.getAttribute('aria-label') ?? null,
    open: here?.querySelector('.quarter.open')?.getAttribute('data-quarter') ?? null,
    picked: here?.querySelector('.option.picked')?.getAttribute('aria-label') ?? null,
    marks: here ? [...here.querySelectorAll('[data-kind]')].map((one) => !!one.querySelector('.glyph')) : [],
  }
}
"""
def settles(page, condition: str, patience: int = 2000) -> bool:
    try:
        page.wait_for_function(condition, timeout=patience)
    except PlaywrightTimeout:
        return False
    return True
def palette(page) -> None:
    say("--- Ctrl+Shift+P ---")
    page.keyboard.press("Control+Shift+KeyP")
    page.wait_for_timeout(300)
    field = page.evaluate(FIELD)
    if field != {"value": ">", "caret": 1}:
        wrong(f"Ctrl+Shift+P did not open the palette on the commands: {field}")
    else:
        say("from a note            -> '>' with the caret after it")
    page.screenshot(path=str(SHOTS / "commands.png"))
    page.keyboard.type("fold")
    page.wait_for_timeout(200)
    page.keyboard.press("Control+Shift+KeyP")
    page.wait_for_timeout(300)
    field = page.evaluate(FIELD)
    if field != {"value": ">fold", "caret": 5}:
        wrong(f"a second press did not put the mark in front, once: {field}")
    else:
        say("pressed again          -> '>fold', the caret at the end")
    page.keyboard.press("Escape")
    if not settles(page, f"() => ({FIELD})() === null"):
        wrong("Escape did not close the palette")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.wait_for_timeout(400)
    row = page.locator(".orden-row").first
    if row.count():
        row.click()
        page.wait_for_timeout(250)
    page.keyboard.press("Control+Shift+KeyP")
    page.wait_for_timeout(300)
    field = page.evaluate(FIELD)
    if field is None or field["value"] != ">":
        wrong(f"the chord did not answer in the file list: {field}")
    else:
        say("from the file list     -> '>' as well")
    page.keyboard.press("Escape")
    if not settles(page, f"() => ({FIELD})() === null"):
        wrong("Escape did not close the palette over the file list")
def heading_key(page) -> None:
    say("--- the heading key undoes itself ---")
    page.evaluate(
        """() => {
          const view = window.ordenApp.views.of(window.ordenApp.workspace.panes.focusedId)
          view?.dispatch({ selection: { anchor: 6 } })
          view?.focus()
        }"""
    )
    page.wait_for_timeout(250)
    heading = page.evaluate(LINE)
    page.keyboard.press("Control+Digit1")
    page.wait_for_timeout(300)
    if page.evaluate(LINE).startswith("#"):
        wrong(f"Ctrl+1 on a first-level heading did not make it prose: {page.evaluate(LINE)!r}")
    else:
        say(f"Control+1              -> {page.evaluate(LINE)!r}")
    page.keyboard.press("Control+Digit1")
    page.wait_for_timeout(300)
    if page.evaluate(LINE) != heading:
        wrong(f"Ctrl+1 did not make it a heading again: {page.evaluate(LINE)!r}")
    else:
        say(f"Control+1 again        -> {page.evaluate(LINE)!r}")
QUARTERS = [
    ["New note", "New canvas", "New notebook"],
    ["Online terminal"],
    ["New web page", "Pass"],
]
OFFERED = [one for quarter in QUARTERS for one in quarter]
def chooser(page) -> None:
    say("--- Ctrl+T ---")
    before = len(page.evaluate(STATE)["tabs"])
    page.keyboard.press("Control+KeyT")
    if not settles(page, f"() => ({NEW_TAB})().quarters.length > 0"):
        wrong(f"Ctrl+T drew no sun under its address field: {page.evaluate(NEW_TAB)}")
    new = page.evaluate(NEW_TAB)
    state = page.evaluate(STATE)
    if len(state["tabs"]) != before + 1 or not new["newTab"]:
        wrong(f"Ctrl+T did not make a new tab: {state['active']}")
    else:
        say("Control+T              -> a new tab")
    if not settles(page, f"() => ({NEW_TAB})().address") or page.evaluate(NEW_TAB)["picked"]:
        wrong(f"the new tab's address did not take the keyboard over a sun with nothing picked: {page.evaluate(NEW_TAB)}")
    else:
        say("the keyboard           -> in the address, over the sun, nothing picked")
    if new["quarters"] != QUARTERS:
        wrong(f"the kinds are not in their quarters: {new['quarters']}")
    else:
        say(f"the quarters           -> {new['quarters']}")
    if new["letters"] != ["N", "C", "P", "O", "W", "K"]:
        wrong(f"the options do not wear their letters: {new['letters']}")
    settles(page, f"() => ({CALLED})().title === 'New tab'")
    called = page.evaluate(CALLED)
    if called != {"label": "New tab", "title": "New tab"}:
        wrong(f"the new tab is not called New tab: {called}")
    else:
        say("its name               -> New tab, in the strip and on the window")
    page.screenshot(path=str(SHOTS / "new-tab.png"))
    page.evaluate("() => document.querySelector('[data-new-here]')?.focus()")
    page.keyboard.press("KeyC")
    if not settles(page, "() => window.ordenApp.workspace.active?.kind === 'canvas'", 4000):
        wrong(f"C on a new tab made no plane: {page.evaluate(STATE)['active']}")
    state = page.evaluate(STATE)
    if len(state["tabs"]) != before + 1 or any(one["kind"] == "web" for one in state["tabs"]):
        wrong(f"the plane did not take the new tab's place: {state['tabs']}")
    else:
        say("C                      -> a plane, where the new tab was")
    say("--- the plus ---")
    before = len(page.evaluate(STATE)["tabs"])
    page.locator(".strip button.new").first.click()
    if not settles(page, f"() => ({NEW_TAB})().quarters.length > 0"):
        wrong("the plus made no new tab")
    new = page.evaluate(NEW_TAB)
    if new["menu"]:
        wrong("the plus still hangs a menu")
    if not new["newTab"] or len(page.evaluate(STATE)["tabs"]) != before + 1:
        wrong(f"the plus did not make a new tab: {page.evaluate(STATE)['active']}")
    else:
        say("the plus               -> a new tab, no menu")
    if not settles(page, f"() => ({NEW_TAB})().address"):
        wrong("the plus did not put the keyboard in the new tab's address")
    choose_kind(page, "web")
    settles(page, f"() => window.ordenApp.workspace.active?.kind === 'web' && !({NEW_TAB})().newTab", 4000)
    state = page.evaluate(STATE)
    address = page.evaluate("() => window.ordenApp.workspace.active?.address ?? ''")
    if (
        len(state["tabs"]) != before + 1
        or page.evaluate(NEW_TAB)["newTab"]
        or not address.startswith(("https://", "http://"))
    ):
        wrong(f"a web page chosen on a new tab did not open the search engine in its place: {address!r} {state['tabs']}")
    else:
        say(f"New web page pressed   -> {address}, in its place")
    page.keyboard.press("Control+KeyW")
    page.wait_for_timeout(300)
def unsaved(page) -> None:
    say("--- a tab of each kind, and nothing on disk ---")
    files = page.evaluate(STATE)["files"]
    for kind, row in (
        ("canvas", "New canvas"),
        ("pages", "New notebook"),
        ("web", "New web page"),
    ):
        page.keyboard.press("Control+KeyT")
        choose_kind(page, kind)
        settles(
            page,
            f"() => window.ordenApp.workspace.active?.kind === '{kind}' && !window.ordenApp.workspace.isNewTab(window.ordenApp.workspace.active)",
            4000,
        )
        page.wait_for_timeout(300)
        state = page.evaluate(STATE)
        if state["active"] != {"kind": kind, "path": None}:
            wrong(f"{row} did not open an unsaved {kind}: {state['active']}")
        else:
            say(f"{row:<22} -> a {kind} tab, path null")
        if state["files"] != files:
            wrong(f"{row} wrote something into the space: {state['files']}")
    say(f"the strip              -> {[one['shown'] for one in page.evaluate(STATE)['tabs']]}")
    page.screenshot(path=str(SHOTS / "unsaved-tabs.png"))
def saving(page) -> None:
    say("--- saving: a place for a new tab, Ctrl+S, a web tab ---")
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          const tab = ws.tabs.find((one) => one.kind === 'canvas')
          if (tab) ws.activate(tab.id)
        }"""
    )
    page.wait_for_timeout(400)
    files = page.evaluate(STATE)["files"]
    page.keyboard.press("Control+KeyS")
    if not DRIVE.waited(page, "() => !!document.querySelector('[role=\"dialog\"] input')", "the layer"):
        wrong("Ctrl+S on an untouched plane did not ask where it goes")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    if page.evaluate(STATE)["files"] != files:
        wrong("Ctrl+S on an untouched plane wrote a file before it was answered")
    else:
        say("Control+S on a plane   -> asked where, nothing written")
    page.evaluate("() => window.ordenApp.workspace.openBlank()")
    page.wait_for_timeout(400)
    page.evaluate("() => window.ordenApp.views.of(window.ordenApp.workspace.panes.focusedId)?.focus()")
    page.keyboard.type("Plan for Monday")
    page.wait_for_timeout(1200)
    state = page.evaluate(STATE)
    if (state["active"] or {}).get("path") is not None or "Plan for Monday.md" in state["files"]:
        wrong(f"typing into a new tab made it a file: {state['active']}")
    elif not page.evaluate(DOTTED):
        wrong("the new note wears no dot")
    else:
        say("typed into a new tab   -> still a tab, with its dot")
    page.screenshot(path=str(SHOTS / "typed-new-tab.png"))
    page.keyboard.press("Control+KeyS")
    DRIVE.wait_for(page, "() => !!document.querySelector('[role=\"dialog\"] input')", "the layer")
    offered = page.locator('[role="dialog"] input').first.input_value()
    page.screenshot(path=str(SHOTS / "save-layer.png"))
    page.keyboard.press("Enter")
    DRIVE.wait_for(
        page,
        "() => (window.ordenApp.workspace.active?.path ?? '').endsWith('/Plan for Monday.md')",
        "the note saved",
    )
    say(f"Control+S, Enter       -> {offered!r} saved as Plan for Monday.md")
    page.keyboard.press("Control+KeyS")
    page.wait_for_timeout(500)
    if page.locator('[role="dialog"] input').count():
        wrong("Ctrl+S on a note with a file asked something")
    else:
        say("Control+S on a note    -> nothing asked")
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          const tab = ws.tabs.find((one) => one.kind === 'web' && one.path === null)
          if (tab) ws.activate(tab.id)
        }"""
    )
    page.wait_for_timeout(400)
    if page.evaluate(DOTTED):
        wrong("a web tab wears the dot")
    page.keyboard.press("Control+KeyS")
    DRIVE.wait_for(page, "() => !!document.querySelector('[role=\"dialog\"] input')", "the layer")
    page.keyboard.press("Enter")
    DRIVE.wait_for(
        page,
        "() => (window.ordenApp.workspace.active?.path ?? '').endsWith('.url')",
        "the web tab saved",
    )
    say(f"Control+S on a web tab -> {page.evaluate(STATE)['active']['path']}")
def nothing_open(page) -> None:
    say("--- nothing open ---")
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          for (const tab of [...ws.tabs]) ws.close(tab.id)
        }"""
    )
    page.wait_for_timeout(800)
    state = page.evaluate(STATE)
    if state["tabs"]:
        wrong(f"closing every tab left something open: {state['tabs']}")
    else:
        say("every tab closed       -> nothing open, and nothing made")
    settles(page, "() => !!document.activeElement?.closest('[data-new-here]')")
    here = page.evaluate(HERE)
    if here["kinds"] != OFFERED:
        wrong(f"the empty pane does not offer the kinds: {here['kinds']}")
    else:
        say(f"the kinds              -> {here['kinds']}")
    if not here["keys"] or here["open"] or here["told"]:
        wrong(f"the sun did not take the keyboard with nothing picked: {here}")
    else:
        say("the keyboard           -> on the sun, nothing picked")
    if here["middle"]:
        wrong("the sun still has a button in its middle (lxorb/orden-issues#2379)")
    else:
        say("the middle             -> no button")
    if not all(here["marks"]):
        wrong(f"an option wears no mark at all: {here['marks']}")
    page.screenshot(path=str(SHOTS / "nothing-open.png"))
    tab_stop(page, "header .overview", "tab-stop")
    overview(page)
    glow(page)
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(250)
    here = page.evaluate(HERE)
    if here["open"] != "notes" or here["told"] != "Notes":
        wrong(f"ArrowUp did not open the notes: {page.evaluate(HERE)}")
    else:
        say("ArrowUp                -> the notes open")
    for _ in range(3):
        page.keyboard.press("ArrowRight")
    page.wait_for_timeout(250)
    if page.evaluate(HERE)["picked"] != "New notebook":
        wrong(f"the arrows do not walk the notes to the end: {page.evaluate(HERE)}")
    else:
        say("ArrowRight x3          -> New notebook, at the end")
    page.screenshot(path=str(SHOTS / "nothing-open-notes.png"))
    page.keyboard.press("Enter")
    settles(page, "() => window.ordenApp.workspace.active?.kind === 'pages'", 4000)
    state = page.evaluate(STATE)
    if state["active"] != {"kind": "pages", "path": None}:
        wrong(f"Enter did not make a notebook: {state['active']}")
    else:
        say("Enter                  -> an unsaved notebook")
    held_over_the_buttons(page)
OVERVIEW = "() => !!document.querySelector('[role=dialog][aria-label=Tabs]')"
def overview(page) -> None:
    page.keyboard.press("Enter")
    if not settles(page, OVERVIEW):
        wrong("Enter did not open the overview")
    page.wait_for_timeout(600)
    page.keyboard.press("Escape")
    if not settles(page, f"() => !({OVERVIEW})() && ({HERE})().keys"):
        wrong(f"Escape did not leave the overview for the sun: {page.evaluate(HERE)}")
    else:
        say("Enter                  -> the overview, and Escape back")
GLOWS = """() => {
  window.glows = { moved: null, lit: null }
  const sun = document.querySelector('[data-new-here] .sun')
  sun.addEventListener('pointermove', () => (window.glows.moved = performance.now()), { once: true, capture: true })
  const look = () => {
    const one = sun.querySelector('.option.picked')
    const alpha = one ? Number(/\\/ ([\\d.]+)\\)/.exec(getComputedStyle(one).filter)?.[1] ?? 0) : 0
    if (alpha > 0.1 && Number(getComputedStyle(one).opacity) > 0.2) {
      window.glows.lit = performance.now()
      window.glows.kind = one.dataset.kind
    } else if (sun.isConnected) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}"""
SPOT = """([reach, angle]) => {
  const box = document.querySelector('[data-new-here] .sun').getBoundingClientRect()
  const turn = ((angle - 90) * Math.PI) / 180
  const unit = box.width / 680
  return [box.x + box.width / 2 + reach * unit * Math.cos(turn), box.y + box.height / 2 + reach * unit * Math.sin(turn)]
}"""
def glow(page) -> None:
    say("--- the light under the pointer (lxorb/orden-issues#1803) ---")
    for name, rest, most in (("settled", 1200, 100), ("half grown", 100, 100), ("not grown yet", 0, 200)):
        for kind, angle in (("note", -46), ("canvas", 0), ("pages", 46)):
            page.mouse.move(2, 2)
            page.wait_for_timeout(700)
            onto = page.evaluate(SPOT, [230, angle])
            page.mouse.move(*page.evaluate(SPOT, [100, 0]))
            page.wait_for_timeout(rest)
            page.evaluate(GLOWS)
            page.mouse.move(*onto)
            settles(page, "() => window.glows.lit !== null", 1000)
            seen = page.evaluate("() => window.glows")
            took = None if seen["lit"] is None else round(seen["lit"] - seen["moved"])
            if took is None or took > most or seen["kind"] != kind:
                wrong(f"{kind}, {name}: the light came after {took} ms on {seen.get('kind')}, not within {most}")
            else:
                say(f"{kind:<8}{name:<15}-> lit after {took} ms")
    page.mouse.move(2, 2)
    page.wait_for_timeout(700)
def held_over_the_buttons(page) -> None:
    say("--- Ctrl+T over an empty pane ---")
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          for (const tab of [...ws.tabs]) ws.close(tab.id)
        }"""
    )
    page.wait_for_timeout(800)
    page.keyboard.press("KeyP")
    if not settles(page, "() => window.ordenApp.workspace.active?.kind === 'pages'", 4000):
        wrong(f"P over an empty pane made no notebook: {page.evaluate(STATE)['active']}")
    else:
        say("P                      -> a notebook")
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          for (const tab of [...ws.tabs]) ws.close(tab.id)
        }"""
    )
    page.wait_for_timeout(800)
    page.keyboard.press("Control+KeyT")
    if not settles(page, f"() => ({NEW_TAB})().newTab"):
        wrong("Ctrl+T over an empty pane made no new tab")
    else:
        say("Control+T              -> a new tab, as anywhere")
    page.screenshot(path=str(SHOTS / "over-nothing-open.png"))
FITS = """() => {
  const here = document.querySelector('[data-new-here]')
  const sun = here?.querySelector('.sun')
  if (!here || !sun) return null
  const room = here.getBoundingClientRect()
  const box = sun.getBoundingClientRect()
  return {
    inside: box.left >= room.left - 1 && box.right <= room.right + 1 && box.top >= room.top - 1 && box.bottom <= room.bottom + 1,
    kinds: here.querySelectorAll('[data-kind]').length,
    labels: here.querySelectorAll('[data-kind] .label').length,
  }
}"""
def small(page) -> None:
    say("--- a small window ---")
    page.set_viewport_size({"width": 820, "height": 520})
    page.wait_for_timeout(500)
    fits = page.evaluate(FITS)
    if not fits or not fits["inside"] or fits["kinds"] != len(OFFERED):
        wrong(f"the sun does not fit a small window with every kind: {fits}")
    else:
        say(f"a small window         -> the sun fits, {fits['kinds']} kinds")
    page.screenshot(path=str(SHOTS / "small.png"))
    page.set_viewport_size({"width": 1440, "height": 900})
    page.wait_for_timeout(500)
    fits = page.evaluate(FITS)
    if not fits or fits["labels"] != len(OFFERED):
        wrong(f"a large window again does not name every option: {fits}")
    else:
        say("a large window again   -> every option named")
RING = """() => {
  const room = document.querySelector('[data-new-here] .room')
  const ring = getComputedStyle(room, '::after')
  if (ring.outlineStyle === 'none') return null
  const box = room.getBoundingClientRect()
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const edges = [...room.querySelectorAll('.quarter .shape')].flatMap((one) => {
    const at = one.getBoundingClientRect()
    return [x - at.left, at.right - x, y - at.top, at.bottom - y]
  })
  return { line: ring.outlineStyle, ring: parseFloat(ring.width) / 2, wheel: Math.max(...edges) }
}"""
FOLDING = """() => new Promise((done) => {
  const from = performance.now()
  const look = () => {
    const out = [...document.querySelectorAll('[data-new-here] .option .shape')].some((one) => one.getAttribute('d'))
    if (out) requestAnimationFrame(look)
    else done(Math.round(performance.now() - from))
  }
  look()
})"""
def tab_stop(page, start: str, name: str) -> None:
    say("--- Tab reaches the wheel ---")
    if page.evaluate(RING):
        wrong("the wheel wears the focus ring though nobody pressed Tab")
    page.evaluate("(start) => document.querySelector(start).focus()", start)
    for _ in range(12):
        page.keyboard.press("Tab")
        if page.evaluate(HERE)["keys"]:
            break
    ring = page.evaluate(RING)
    if not page.evaluate(HERE)["keys"] or not ring or ring["line"] != "solid":
        wrong(f"Tab does not stop at the wheel with the focus ring: {page.evaluate(HERE)} {ring}")
    elif abs(ring["ring"] - ring["wheel"]) > 3:
        wrong(f"the focus ring does not lie on the wheel's edge: {ring}")
    else:
        say(f"Tab                    -> the wheel, in the focus ring: {ring}")
    page.screenshot(path=str(SHOTS / f"{name}.png"))
    page.keyboard.press("ArrowUp")
    if page.evaluate(HERE)["open"] != "notes" or page.evaluate(RING):
        wrong(f"ArrowUp does not hand the light to the notes: {page.evaluate(HERE)} {page.evaluate(RING)}")
    DRIVE.steady(page, f"{name}-open")
    page.keyboard.press("Escape")
    page.screenshot(path=str(SHOTS / f"{name}-folding.png"))
    say(f"Escape                 -> the notes folded away {page.evaluate(FOLDING)} ms after the shot")
def phone(browser) -> None:
    say("--- a phone, tabs open and none in front ---")
    page = DRIVE.page(browser, viewport={"width": 390, "height": 844}, user_agent=PHONE_AGENT, has_touch=True, is_mobile=True, color_scheme="dark")
    DRIVE.open(page)
    DRIVE.seed(page, "# Kestrel\n\nA kestrel hangs on the wind.\n")
    DRIVE.open_note(page, "Kestrel")
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.closePanel(); ws.newTab() }")
    if not DRIVE.waited(page, "() => !!document.querySelector('[data-new-here] .quarter')", "the wheel on a phone"):
        wrong("a new tab on a phone drew no wheel")
    DRIVE.steady(page, "phone")
    if page.evaluate(HERE)["middle"]:
        wrong("a phone's wheel still has a button in its middle (lxorb/orden-issues#2379)")
    tab_stop(page, "header [data-phone-back]", "phone-tab-stop")
    tabs = page.locator("header [data-tabs-button]")
    if not tabs.count():
        wrong("a phone's title bar has no way to its tabs from the wheel")
    else:
        tabs.tap()
        page.locator("[data-tab-grid] [data-tab-card]").first.wait_for(state="visible")
        DRIVE.steady(page, "phone-tabs")
        say("Tabs tapped            -> the open tabs")
    page.context.close()
def drive(browser) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    phone(browser)
    context = browser.new_context(
        viewport={"width": 1440, "height": 900},
        user_agent=DESKTOP_AGENT,
        color_scheme="dark",
    )
    context.add_init_script("localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-pass']))")
    page = context.new_page()
    page.set_default_timeout(8000)
    page.on("pageerror", lambda error: say(f"page error: {error}"))
    DRIVE.open(page)
    page.wait_for_timeout(800)
    say(f"{page.evaluate(SEED)} file(s) in the space")
    page.wait_for_timeout(500)
    page.evaluate("() => window.ordenApp.views.of(window.ordenApp.workspace.panes.focusedId)?.focus()")
    page.wait_for_timeout(200)
    palette(page)
    heading_key(page)
    page.evaluate("() => window.ordenApp.views.of(window.ordenApp.workspace.panes.focusedId)?.focus()")
    chooser(page)
    unsaved(page)
    saving(page)
    nothing_open(page)
    small(page)
    page.screenshot(path=str(SHOTS / "after.png"))
    context.close()
def main() -> int:
    with DRIVE.session() as browser:
        drive(browser)
    return DRIVE.verdict("everything the drive checked was right")
raise SystemExit(main())
