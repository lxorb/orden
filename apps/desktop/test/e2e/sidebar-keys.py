import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, chats=True)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
OPEN = "(side) => window.ordenApp.workspace.openOn(side) !== null"
DOC = "() => window.ordenApp.workspace.active?.doc ?? ''"
UP = "!!document.querySelector('.palette input')"
SYSTEMS = {
    "linux": (
        None,
        "Control",
        {"left": ["Control+Shift+L", "Control+b"], "right": ["Control+.", "Control+Alt+B"]},
        {"left": "Control+Shift+L", "right": "Control+."},
        ["Control+Meta+S", "Control+Meta+I"],
        {"tree": "Control+Shift+E", "chats": "Control+Shift+U"},
    ),
    "mac": (
        MAC,
        "Meta",
        {"left": ["Control+Meta+S", "Meta+b"], "right": ["Meta+.", "Control+Meta+I"]},
        {"left": "Control+Meta+S", "right": "Meta+."},
        ["Meta+Shift+L", "Meta+Alt+B"],
        {"tree": "Meta+Alt+ArrowLeft", "chats": "Meta+Alt+ArrowRight"},
    ),
}
TERMINAL = """async () => {
  const ws = window.ordenApp.workspace
  await ws.openUnsaved('terminal', JSON.stringify({ shell: 'ssh:pi', folder: null, key: 'keys' }), 'pi', null, true)
  const { sessionOf } = await window.ordenApp.terminals()
  window.session = sessionOf(ws.active)
}"""
def is_open(page: Page, side: str) -> bool:
    return page.evaluate(OPEN, side)
def press(page: Page, key: str) -> None:
    page.evaluate("() => document.activeElement instanceof HTMLElement && document.activeElement.blur()")
    page.keyboard.press(key)
def flips(page: Page, system: str, side: str, key: str, at: str = "nothing") -> None:
    for _round in range(2):
        was = is_open(page, side)
        if at == "nothing":
            press(page, key)
        else:
            page.keyboard.press(key)
        try:
            wait_for(page, f"() => ({OPEN})({json.dumps(side)}) === {json.dumps(not was)}", f"{key} to toggle the {side} sidebar", 5)
        except SystemExit as gave_up:
            wrong(f"{system}, on {at}: {gave_up}")
            return
        say(f"{system}, on {at}: {key} {'opened' if not was else 'closed'} the {side} sidebar")
def still(page: Page, system: str, key: str, at: str = "nothing") -> None:
    before = {side: is_open(page, side) for side in ("left", "right")}
    if at == "nothing":
        press(page, key)
    else:
        page.keyboard.press(key)
    page.wait_for_timeout(500)
    after = {side: is_open(page, side) for side in ("left", "right")}
    if after != before:
        wrong(f"{system}, on {at}: {key} toggles a sidebar ({before} -> {after})")
def hinted(page: Page, system: str, side: str, key: str) -> None:
    toggle = page.locator(f'[data-side-toggle="{side}"]:visible').first
    if not toggle.count():
        say(f"{system}: no {side} toggle on show")
        return
    said = toggle.get_attribute("aria-keyshortcuts") or ""
    if said != key:
        wrong(f"{system}: the {side} toggle says {said!r}, not {key!r}")
    toggle.hover()
    page.wait_for_selector('[role="tooltip"]', timeout=5000)
    DRIVE.shot(page, f"{system}-tip-{side}")
    page.mouse.move(640, 500)
def searches(page: Page, system: str, mod: str, at: str) -> None:
    page.keyboard.press(f"{mod}+k")
    wait_for(page, UP, f"{system}, on {at}: search on {mod}+K", 5)
    page.keyboard.press(f"{mod}+k")
    wait_for(page, f"!({UP})", f"{system}, on {at}: search gone on {mod}+K again", 5)
    say(f"{system}, on {at}: {mod}+K opened and closed search")
def panels(page: Page, system: str, keys: dict[str, str]) -> None:
    for panel in ("chats", "tree"):
        press(page, keys[panel])
        wait_for(page, f"window.ordenApp.workspace.openOn('left') === {json.dumps(panel)}", f"{system}: {keys[panel]} to show {panel}", 5)
        say(f"{system}: {keys[panel]} showed {panel}")
def writing(page: Page, system: str, mod: str) -> None:
    DRIVE.seed(page, "# Keys\n\nplain\n")
    DRIVE.open_note(page, "Keys")
    page.locator(".cm-line", has_text="plain").first.dblclick()
    still(page, system, f"{mod}+b", "words chosen in a note")
    if "**plain**" not in page.evaluate(DOC):
        wrong(f"{system}: {mod}+B in a note is not bold: {page.evaluate(DOC)!r}")
    page.keyboard.press("ArrowRight")
    searches(page, system, mod, "a note")
    flips(page, system, "right", f"{mod}+.", "a note")
def drawing(page: Page, system: str, mod: str) -> None:
    page.evaluate("() => window.ordenApp.workspace.createCanvas(undefined, 'Board.canvas')")
    wait_for(page, "window.ordenApp.workspace.active?.path?.endsWith('.canvas')", "a canvas")
    page.locator(".canvas:visible").first.click(position={"x": 60, "y": 200})
    searches(page, system, mod, "a canvas")
    flips(page, system, "left", f"{mod}+b", "a canvas")
    flips(page, system, "right", f"{mod}+.", "a canvas")
def typing(page: Page, system: str, mod: str) -> None:
    page.evaluate(TERMINAL)
    wait_for(page, "!!window.session?.term.element?.getElementsByClassName('xterm-screen')[0]?.getBoundingClientRect().width", "a terminal")
    page.evaluate("() => window.session.term.focus()")
    if system == "mac":
        flips(page, system, "left", "Meta+b", "a terminal")
    else:
        for key in ("b", "k"):
            page.evaluate("() => window.session.term.focus()")
            still(page, system, f"Control+{key}", "a terminal")
            if page.evaluate(f"() => {UP}"):
                wrong(f"{system}: Ctrl+{key.upper()} in a terminal opened search without asking")
            asked = page.evaluate("() => window.session.keyAsk?.initial ?? null")
            say(f"{system}: Ctrl+{key.upper()} in a terminal asks, and starts on the {asked}")
            if asked != "shell":
                wrong(f"{system}: Ctrl+{key.upper()} in a terminal is not the shell's to begin with: {asked!r}")
            page.evaluate("() => window.session.answer(null)")
    page.evaluate("() => window.session.term.focus()")
    flips(page, system, "right", f"{mod}+.", "a terminal")
def drive(browser: Browser) -> None:
    for system, (agent, mod, keys, shown, gone, sides) in SYSTEMS.items():
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 800}, **({"user_agent": agent} if agent else {}))
        DRIVE.open(page)
        for side, both in keys.items():
            for key in both:
                flips(page, system, side, key)
            hinted(page, system, side, shown[side])
        for key in gone:
            still(page, system, key)
        panels(page, system, sides)
        if system != "mac":
            writing(page, system, mod)
        drawing(page, system, mod)
        typing(page, system, mod)
        DRIVE.shot(page, system)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the sidebars, the panels and search answer their keys on a Mac and elsewhere, and a note, a canvas and a terminal each keep their own"))
