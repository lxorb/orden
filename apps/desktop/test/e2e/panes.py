import json
import random
from typing import Any
from playwright.sync_api import Page
from harness import Drive, tab_press
from kit import DESK, PHONE
from tabs_kit import WS, front_is, middle, opened, spot, still

DRIVE = Drive(__file__)
STEPS = 150
MARKS = {
    "terminal": ".terminal",
    "web": ".web",
    "todos": "[data-todos-board]",
    "settings": '[role="region"][aria-label="Settings"]',
    "canvas": ".canvas.orden-host",
    "pages": ".pages",
    "note": '.editor[data-region="editor"], .read',
}
KINDS = {
    "note": f"async () => {{ const ws = {WS}; await ws.openEntry(await ws.noteFrom('# Kestrel\\n\\nIt hangs on the wind.\\n', ws.activeSpace.root), {{ activate: true }}) }}",
    "terminal": f"() => {WS}.openUnsaved('terminal', JSON.stringify({{ shell: 'bash', folder: null, key: 'front' }}), 'Shell', null, true)",
    "web": f"() => {WS}.openPage('http://127.0.0.1:9/')",
    "todos": "async () => (await window.ordenApp.tasks()).openTodos()",
    "canvas": f"() => {WS}.newCanvas()",
    "pages": f"() => {WS}.createPages({WS}.activeSpace.root, 'Front.pages')",
    "settings": "() => window.ordenApp.settings.show('general')",
}
WHOLE = """
(marks) => {
  const ws = window.ordenApp.workspace
  const bad = []
  const panes = ws.panes.all
  const ids = ws.tabs.map((one) => one.id)
  if (new Set(ids).size !== ids.length) bad.push('a tab is held twice')
  if (ws.tabs.some((one) => !panes.some((pane) => pane.id === one.paneId))) bad.push('a tab sits in a pane that is gone')
  if (!panes.some((pane) => pane.id === ws.panes.focusedId)) bad.push('the pane worked in is gone')
  if (document.querySelectorAll('[data-pane]').length !== panes.length) bad.push('not every pane is drawn once')
  for (const pane of panes) {
    const held = ws.tabsIn(pane.id).map((one) => one.id)
    if (panes.length > 1 && !held.length) bad.push('a pane stands empty beside others')
    const strips = [...document.querySelectorAll(`[data-strip="${pane.id}"]`)]
    const drawn = strips.flatMap((one) => [...one.querySelectorAll('.pick')].map((pick) => pick.dataset.tab))
    if (strips.length !== 1) bad.push(`a pane has ${strips.length} strips`)
    else if (drawn.join() !== held.join()) bad.push(`a strip shows ${drawn.length} tabs of ${held.length}, or in another order`)
    const tab = ws.showing(pane.id)
    const card = document.querySelector(`[data-pane="${pane.id}"] .card`)
    const shown = Object.keys(marks).filter((kind) => [...(card?.querySelectorAll(marks[kind]) ?? [])].some((one) => one.checkVisibility()))
    const want = !tab ? '' : tab.kind === 'view' && tab.path === null && !marks[tab.kind] ? shown.join() : tab.kind
    if (tab && !held.includes(tab.id)) bad.push('a pane shows a tab it does not hold')
    if ((want in marks || want === '') && shown.join() !== want) bad.push(`a ${want || 'bare'} pane shows ${shown.join() || 'nothing'}`)
  }
  return bad
}
"""
SHOWN = (
    f"(() => {{ const marks = {json.dumps(MARKS)}; const card = document.querySelector('[data-pane] .card');"
    " return Object.keys(marks).filter((one) => [...card.querySelectorAll(marks[one])].some((node) => node.checkVisibility())).join() })()"
)
LUCK = "const luck = (all) => all[Math.floor(Math.random() * all.length)]; const tab = luck(ws.tabs)?.id; const pane = luck(ws.panes.all).id;"
ACTS = {
    "a note": "ws.openBlank('N' + Math.random().toString(36).slice(2, 6), '# N')",
    "a new tab": "ws.newTab()",
    "a terminal": "ws.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k' + Math.random() }), 'Shell', null, true)",
    "a page": "ws.openPage('http://127.0.0.1:9/' + Math.floor(Math.random() * 9))",
    "split": "if (tab && ws.panes.all.length < 4) ws.split(Math.random() < 0.5 ? 'row' : 'column', tab)",
    "close": "if (tab) ws.close(tab, false)",
    "close a pane": "ws.closePane(pane)",
    "activate": "if (tab) ws.activate(tab)",
    "move": "if (tab) ws.moveTab(tab, pane, Math.random() < 0.5 ? null : 1)",
    "drop": "if (tab) ws.dropTab(tab, { kind: 'pane', paneId: pane, zone: luck(['left', 'right', 'top', 'bottom', 'middle']) })",
    "reopen": "void ws.reopenClosed()",
    "read": "ws.toggleReading()",
}
KEYS = ("Control+Tab", "Control+Shift+Tab", "Control+w", "Control+Shift+t", "Control+t")
def whole(page: Page, after: str, patience: float = 10) -> bool:
    good = f"!({WHOLE})({json.dumps(MARKS)}).length"
    try:
        DRIVE.wait_for(page, good, after, patience)
        return True
    except SystemExit:
        DRIVE.wrong(f"{after}: {page.evaluate(WHOLE, MARKS)}")
        return False
def pages(page: Page) -> None:
    page.route("http://127.0.0.1:9/**", lambda route: route.fulfill(body="<p>page</p>", content_type="text/html"))
@DRIVE.part(**DESK)
def every_kind_after_every_kind(page: Page) -> None:
    pages(page)
    ids: dict[str, Any] = {}
    for kind, code in KINDS.items():
        page.evaluate(code)
        page.locator(f"[data-pane] {MARKS[kind]}").first.wait_for()
        ids[kind] = page.evaluate(f"() => {WS}.activeTabId")
    kinds = list(ids)
    for apart in range(1, len(kinds)):
        for at in range(len(kinds)):
            kind = kinds[(at * apart) % len(kinds)]
            still(page)
            page.mouse.click(*tab_press.tab_at(page.evaluate, tab_press.pick(ids[kind]), kind))
            try:
                DRIVE.wait_for(page, f"{SHOWN} === '{kind}'", f"{kind} alone", 10)
            except SystemExit:
                front = page.evaluate(f"() => {WS}.active?.kind")
                DRIVE.wrong(
                    f"the tab of the {kind} pressed, the pane shows {page.evaluate(SHOWN)} and the front is {front}"
                )
@DRIVE.part(**DESK)
def any_run_of_acts(page: Page) -> None:
    pages(page)
    page.evaluate("() => { let at = 7; Math.random = () => (at = (at * 16807) % 2147483647) / 2147483647 }")
    dice = random.Random(2373)
    trail: list[str] = []
    for _ in range(STEPS):
        if dice.random() < 0.2:
            key = dice.choice(KEYS)
            trail.append(key)
            page.keyboard.press(key)
        else:
            act = dice.choice(list(ACTS))
            trail.append(act)
            page.evaluate(f"async () => {{ const ws = {WS}; {LUCK} {ACTS[act]} }}")
        if not whole(page, " | ".join(trail[-8:])):
            break
@DRIVE.part(**DESK)
def notes_side_by_side(page: Page) -> None:
    names = ["First", "Second", "Third", "Fourth", "Fifth"]
    opened(DRIVE, page, *names)
    stack = '.stack[data-region="editor"]'
    page.evaluate(f"() => {WS}.toggleStacked()")
    page.locator(f"{stack} .column .cm-content").nth(4).wait_for()
    spines = [one.strip() for one in page.locator(f"{stack} .column .spine").all_inner_texts()]
    DRIVE.check(spines == names, f"the columns are {spines}")
    page.locator(f"{stack} .column .spine").first.click()
    front_is(DRIVE, page, "First", "its spine pressed")
    page.evaluate(f"() => {WS}.split('row')")
    stacked = f"{WS}.panes.all.length === 2 && {WS}.panes.all.filter((one) => one.stacked).length === 1"
    DRIVE.waited(page, stacked, "a pane split off to stand plain beside the columns", 10)
    page.evaluate(f"() => {WS}.persist()")
    page.reload()
    DRIVE.ready(page)
    DRIVE.waited(
        page, f"{stacked} && document.querySelectorAll('{stack}').length === 1", "the columns after a reload", 10
    )
WIDTHS = "[...document.querySelectorAll('[data-pane]')].map((one) => Math.round(one.getBoundingClientRect().width))"
def three_wide(page: Page, what: str) -> list[int]:
    DRIVE.waited(page, f"{WIDTHS}.length === 3 && {WS}.tabs.length === 3", what, 10)
    DRIVE.settled(page)
    page.evaluate("() => Promise.all(document.getAnimations().filter((one) => one.playState === 'running' && one.effect.getComputedTiming().endTime !== Infinity).map((one) => one.finished.catch(() => 0)))")
    return page.evaluate(f"() => {WIDTHS}")  # type: ignore[no-any-return]
@DRIVE.part(viewport={"width": 3440, "height": 1440})
def three_side_by_side_on_a_wide_screen(page: Page) -> None:
    opened(DRIVE, page, "First")
    for name in ("Second", "Third"):
        DRIVE.seed(page, f"# {name}\n\nWords about {name}.\n")
        page.evaluate(f"async (name) => {WS}.openAside({WS}.files.find((one) => one.name === `${{name}}.md`).path)", name)
    made = three_wide(page, "three notes side by side")
    DRIVE.check(max(made) - min(made) <= 1, f"three made side by side are {made} wide")
    box = page.locator(".divider[role=separator]").first.bounding_box()
    if not box:
        raise SystemExit("no divider between the panes")
    page.mouse.move(box["x"], 700)
    page.mouse.down()
    page.mouse.move(box["x"] - 300, 700, steps=5)
    page.mouse.up()
    dragged = three_wide(page, "the first divider dragged")
    DRIVE.check(dragged[0] < made[0] - 200 and dragged[1] > made[1] + 200, f"a drag left the panes {dragged} wide")
    DRIVE.check(abs(dragged[2] - made[2]) <= 1, f"a drag of the first divider changed the third pane: {dragged}")
    page.set_viewport_size({"width": 900, "height": 700})
    small = three_wide(page, "a smaller window to keep all three")
    DRIVE.check(min(small) > 0, f"the smaller window shows the panes {small} wide")
    DRIVE.check(not page.evaluate(f"() => {WS}.canSplit('row')"), "a small window with three panes offers a fourth")
    page.evaluate(f"() => {WS}.persist()")
    page.set_viewport_size({"width": 3440, "height": 1440})
    page.reload()
    DRIVE.ready(page)
    back = three_wide(page, "the three after a reload")
    DRIVE.check(all(abs(a - b) <= 2 for a, b in zip(back, dragged)), f"the panes came back {back} wide, not {dragged}")
    held = "document.documentElement.classList.contains('orden-unselectable')"
    page.mouse.move(page.locator(".divider[role=separator]").first.bounding_box()["x"], 700)  # type: ignore[index]
    page.mouse.down()
    DRIVE.waited(page, held, "the divider held", 10)
    page.evaluate(f"() => {WS}.closePane({WS}.panes.all[1].id)")
    DRIVE.waited(page, f"{WIDTHS}.length === 2", "the middle pane closed", 10)
    page.mouse.move(1700, 700, steps=5)
    DRIVE.waited(page, f"!{held}", "the divider let go of as its pane closed", 10)
    page.mouse.up()
@DRIVE.part(**DESK)
def no_way_into_a_pane_scrolls_it(page: Page) -> None:
    lines = "\n\n".join(f"Line {at} runs on." for at in range(200))
    DRIVE.seed(page, *(f"# {name}\n\n[a link](https://example.com)\n\n{lines}\n" for name in ("Left", "Right")))
    DRIVE.open_note(page, "Left")
    page.evaluate(f"() => {{ {WS}.toggleReading(); return {WS}.openAside({WS}.files.find((one) => one.name === 'Right.md').path) }}")
    front_is(DRIVE, page, "Right", "opened beside")
    left, right = page.evaluate(f"() => {WS}.panes.all.map((one) => one.id)")
    beside, over = (middle(page, f'[data-pane="{pane}"]') for pane in (left, right))
    box = f"[...document.querySelectorAll('[data-pane=\"{right}\"] :is(.cm-scroller, .read > .scroller)')].find((one) => one.checkVisibility())"
    seen = f"() => [...{box}.querySelectorAll('.cm-line, p')].find((one) => one.textContent && one.getBoundingClientRect().top > {over[1]}).textContent"
    for kind in ("note", "reading"):
        if kind == "reading":
            page.evaluate(f"() => {WS}.toggleReading()")
            page.locator(f'[data-pane="{right}"] .read a').first.wait_for()
        for what, go in {
            "the mouse": lambda: page.mouse.move(*over, steps=5),
            "the shortcut": lambda: page.keyboard.press("Alt+l"),
            "its tab": lambda: page.mouse.click(*spot(page, "Right", 1)),
        }.items():
            page.mouse.click(*beside)
            DRIVE.waited(page, f"{WS}.panes.focusedId === {json.dumps(left)}", f"the pane beside the {kind} in use", 10)
            page.evaluate(f"() => {{ {box}.scrollTop = 2000 }}")
            DRIVE.settled(page)
            stood = page.evaluate(seen)
            DRIVE.check(page.evaluate(f"() => {box}.scrollTop > 300"), f"the {kind} did not scroll to begin with")
            go()
            DRIVE.waited(page, f"document.activeElement.closest('[data-pane=\"{right}\"]')", f"the keyboard in the {kind} by {what}", 10)
            DRIVE.settled(page)
            now = page.evaluate(seen)
            DRIVE.check(now == stood, f"{what} scrolled the {kind} from {stood!r} to {now!r}")
@DRIVE.part(**PHONE)
def never_side_by_side_on_a_phone(page: Page) -> None:
    DRIVE.seed(page, "# First\n\nWords.\n", "# Second\n\nWords.\n")
    DRIVE.open_note(page, "First")
    DRIVE.check(not page.evaluate(f"() => {WS}.canStack()"), "a phone offers notes side by side")
raise SystemExit(DRIVE.play("a pane shows the tab in front, after any run of acts"))
