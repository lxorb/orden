import io, json
from PIL import Image, ImageChops
from playwright.sync_api import Page
import canvas_kit as ck
from harness import Drive
from kit import DESK
from tabs_kit import WS, carry, file, opened, tree, write

DRIVE = Drive(__file__)
ALL = "localStorage.setItem('orden:overview-spaces', 'all')"
OPEN = "document.documentElement.dataset.overview !== undefined"
SHEET = ".sheet form button"
STILL = """
(selector) => new Promise((done) => {
  let last = '', same = 0, frames = 0
  const look = () => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    const now = box ? [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)] : null
    same = now && JSON.stringify(now) === last ? same + 1 : 0
    last = JSON.stringify(now)
    if (same > 15 || ++frames > 400) done(now)
    else requestAnimationFrame(look)
  }
  look()
})
"""
FOREIGN = """
() => {
  const bar = document.querySelector('header[data-chrome="top"]').getBoundingClientRect().bottom
  const found = new Set()
  for (let x = 4; x < innerWidth; x += 24) for (let y = bar + 4; y < innerHeight; y += 24) {
    const top = document.elementFromPoint(x, y)
    if (top && !top.closest('.canvas, .under, .ground, header[data-chrome="top"], [data-notices]')) found.add(top.className || top.tagName)
  }
  return [...found].map(String)
}
"""
CROSSED = """
() => {
  const all = [...document.querySelectorAll('.canvas .window')].map((one) => [one.getAttribute('aria-label'), one.getBoundingClientRect()])
  return all.flatMap(([a, x]) => all.filter(([b, y]) => a < b && a.split(' ')[0] !== b.split(' ')[0]
    && x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom).map(([b]) => `${a} on ${b}`))
}
"""
BLANK = """
(web) => [...document.querySelectorAll('.canvas .window')].filter((one) => {
  const face = one.querySelector('.face')
  const drawn = face?.querySelector('.read, .screen, img.shot.is-drawn, .kept > *')
  const pictured = face?.querySelector('.picture')?.shadowRoot?.querySelector('svg')
  return one.getAttribute('aria-label') !== web && !pictured && !(drawn && (face.textContent.trim() || face.querySelector('img, svg, canvas')))
}).map((one) => one.getAttribute('aria-label'))
"""
GROUNDS = """
() => {
  const boxes = (all) => [...document.querySelectorAll(all)].map((one) => one.getBoundingClientRect())
  const grounds = boxes('.under .ground')
  const within = (a, b) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom
  return {
    taking: document.querySelectorAll('.under .ground.is-taking').length,
    crossed: grounds.filter((a, i) => grounds.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length,
    outside: boxes('.canvas .window').filter((one) => !grounds.some((ground) => within(one, ground))).length,
  }
}
"""
CLOCK = """
() => {
  const due = new Map()
  let [now, last] = [performance.now(), 0]
  performance.now = () => now
  window.requestAnimationFrame = (run) => (due.set(++last, run), last)
  window.cancelAnimationFrame = (id) => due.delete(id)
  window.frames = (count) => {
    for (let n = 0; n < count; n++) {
      now += 16
      const all = [...due.values()]
      due.clear()
      for (const run of all) run(now)
    }
  }
}
"""
CALM = "document.getAnimations().every((one) => one.playState !== 'running' || one.effect.getTiming().iterations === Infinity)"
def pictured(page: Page) -> Image.Image:
    return Image.open(io.BytesIO(page.screenshot(caret="hide"))).convert("RGB")
def changed(one: Image.Image, other: Image.Image, *box: int) -> int:
    parts = ImageChops.difference(one.crop(box), other.crop(box)).split()
    return sum(ImageChops.lighter(ImageChops.lighter(parts[0], parts[1]), parts[2]).histogram()[31:])
def window(name: str) -> str:
    return f'.canvas .window[aria-label="{name}"]'
def shown(page: Page, on: bool = True) -> None:
    page.keyboard.press("Alt")
    page.keyboard.press("Alt")
    if on:
        DRIVE.wait_for(page, f"{OPEN} && document.querySelector('.canvas')", "the overview on Alt twice")
    else:
        DRIVE.wait_for(page, f"!({OPEN}) && !document.querySelector('.canvas')", "the overview gone on Alt twice")
def tidied(page: Page) -> None:
    page.locator("button.tidy").click()
def place(page: Page, selector: str) -> tuple[float, float]:
    at = page.evaluate(STILL, selector)
    if not at:
        raise SystemExit(f"{selector} is not in the overview")
    return at[0], at[1]
def of_every_space(page: Page) -> None:
    page.evaluate(ALL)
    page.reload()
    DRIVE.ready(page)
def spaces(page: Page, *names: str) -> None:
    for name in names:
        page.evaluate(
            "async (name) => { const ws = window.ordenApp.workspace; const home = ws.activeSpaceId; await ws.addSpace(name);"
            " await ws.showSpace(ws.spaces.find((one) => one.name === name).id);"
            " for (const one of ['one', 'two']) ws.openBlank(`${name} ${one}`, `# ${name} ${one}`);"
            " await ws.showSpace(home) }",
            name,
        )
@DRIVE.part(**DESK)
def opens_over_every_tab(page: Page) -> None:
    opened(DRIVE, page, "Plan", "Pinned")
    tree(page)
    page.evaluate(
        "async () => { const ws = window.ordenApp.workspace; const home = ws.activeSpaceId; await ws.addSpace('Empty'); await ws.showSpace(home);"
        " ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: ws.files.find((one) => one.name === 'Pinned.md').path, is_dir: false })) }"
    )
    page.locator(".tiles .tile").first.click()
    fronts = {
        "the essential": "",
        "a note": f"{WS}.openEntry({WS}.files.find((one) => one.name === 'Plan.md').path, {{ activate: true }})",
        "a web page": f"{WS}.activate({WS}.openPage('https://example.com/'))",
        "a chat": f"{WS}.activate({WS}.openChat())",
        "the settings": f"{WS}.openSettings()",
    }
    for scope in ("this", "all"):
        page.evaluate(f"() => localStorage.setItem('orden:overview-spaces', '{scope}')")
        for what, code in fronts.items():
            page.evaluate(f"async () => {{ await {code or 'null'} }}")
            DRIVE.settled(page)
            front = page.evaluate(f"() => {WS}.active?.shown")
            page.locator("header .overview").first.click()
            DRIVE.waited(
                page,
                f"{OPEN} && document.querySelector('.canvas .window[aria-current=page]')?.getAttribute('aria-label') === {json.dumps(
                    front
                )}",
                f"the overview over {what}, {scope}",
                10,
            )
            shown(page, False)
    page.evaluate(
        "async () => { const ws = window.ordenApp.workspace; await ws.showSpace(ws.spaces.find((one) => one.name === 'Empty').id) }"
    )
    page.evaluate("() => localStorage.setItem('orden:overview-spaces', 'this')")
    shown(page)
    only = page.get_by_role("button", name="Only this space")
    if only.count():
        only.click()
    page.locator(".canvas .blank", has_text="No tabs in this space").wait_for()
@DRIVE.part(**DESK)
def begins_and_ends_as_the_app_looks(page: Page) -> None:
    page.evaluate(
        f"(words) => {{ for (let n = 0; n < 26; n++) {WS}.openBlank(`Sheet ${{n}}`, words) }}",
        "\n\n".join(["Words that fill the page. " * 12] * 12),
    )
    DRIVE.settled(page)
    DRIVE.wait_for(page, CALM, "the strip at rest")
    left, right = page.evaluate(
        "() => { const strip = document.querySelector('[data-strip]'); strip.scrollLeft = 20;"
        " const { left, right } = strip.getBoundingClientRect(); return [Math.ceil(left), Math.floor(right)] }"
    )
    DRIVE.settled(page)
    def alike(one: Image.Image, other: Image.Image, when: str) -> None:
        for what, most, at, to in (
            ("start", 75, left, left + 40),
            ("end", 75, right - 40, right),
            ("whole", 1500, left, right),
        ):
            off = changed(one, other, at, 0, to, 37)
            DRIVE.check(off < most, f"the overview {when} with {off} points of the tab strip changed, {what}")
    before = pictured(page)
    page.evaluate(CLOCK)
    for key in ("Alt", "Alt"):
        page.keyboard.press(key)
    page.locator(".canvas .window").first.wait_for(state="attached")
    page.evaluate("() => window.frames(1)")
    alike(before, pictured(page), "begins")
    page.evaluate("() => window.frames(80)")
    for key in ("Alt", "Alt"):
        page.keyboard.press(key)
    DRIVE.wait_for(page, "document.querySelector('header .overview')?.getAttribute('aria-pressed') !== 'true'", "the way back")
    page.evaluate("() => window.frames(30)")
    last = pictured(page)
    for _ in range(60):
        page.evaluate("() => window.frames(1)")
        if not page.evaluate(f"() => {OPEN}"):
            break
        last = pictured(page)
    DRIVE.wait_for(page, CALM, "the app at rest")
    alike(last, pictured(page), "ends")
@DRIVE.part(**DESK)
def lies_over_the_app(page: Page) -> None:
    of_every_space(page)
    opened(DRIVE, page, "Plan")
    tree(page)
    spaces(page, "Work")
    page.locator(".cm-content:visible").first.click()
    shown(page)
    tidied(page)
    place(page, window("Plan"))
    foreign = page.evaluate(FOREIGN)
    DRIVE.check(not foreign, f"the app lies over the overview: {foreign}")
    page.keyboard.type("LEAK")
    DRIVE.check(
        "LEAK" not in page.evaluate(f"() => {WS}.active.note.text"), "words typed over the overview went into the note behind it"
    )
    DRIVE.wait_for(page, "document.querySelector('.palette input')?.value === 'LEAK'", "the words typed to be looked for")
    page.keyboard.press("Escape")
    page.locator(".palette").wait_for(state="detached")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, f"!({OPEN})", "Escape to put the overview away")
@DRIVE.part(**DESK)
def every_kind_has_a_preview(page: Page) -> None:
    board = json.dumps(
        {"nodes": [{"id": "a", "type": "text", "text": "A card", "x": 0, "y": 0, "width": 260, "height": 120}], "edges": []}
    )
    page.evaluate(
        "async (board) => { const ws = window.ordenApp.workspace; ws.openBlank('Trip', '# Trip\\n\\nWords of the trip.');"
        " ws.openSettings(); ws.activate(ws.openChat()); ws.activate(ws.openPage('https://example.com/'));"
        " ws.activate(ws.openUnsaved('canvas', board, 'Board').id) }",
        board,
    )
    page.locator(".canvas:visible").first.wait_for()
    web = page.evaluate(f"() => {WS}.tabs.find((one) => one.kind === 'web').shown")
    for _ in range(2):
        shown(page)
        DRIVE.waited(page, f"!({BLANK})({json.dumps(web)}).length", "a preview in every window", 15)
        page.keyboard.press("Escape")
        DRIVE.wait_for(page, f"!({OPEN})", "the overview gone")
def dropped(page: Page, name: str, onto: str, answer: str) -> None:
    tidied(page)
    carry(page, place(page, window(name)), place(page, window(onto)))
    if answer:
        page.locator(SHEET, has_text="Only the tab").wait_for()
    if answer == "Escape":
        page.keyboard.press("Escape")
    elif answer:
        page.locator(SHEET, has_text=answer).click()
    page.locator(SHEET).first.wait_for(state="detached")
def lives(page: Page, name: str, space: str, path: str, what: str) -> None:
    DRIVE.waited(
        page,
        f"(() => {{ const ws = {WS}; const tab = ws.tabs.find((one) => one.shown === '{name}');"
        f" return ws.spaces.find((one) => one.id === ws.spaceOfTab(tab))?.name === '{space}' && (tab.path ?? '').endsWith('{path}') }})()",
        f"{what}: {name} in {space} as {path}",
        10,
    )
@DRIVE.part(**DESK)
def to_another_space(page: Page) -> None:
    of_every_space(page)
    opened(DRIVE, page, "Plan", "Brief")
    spaces(page, "Work")
    write(page, {"Plan.md": "theirs\n"}, "Work")
    page.evaluate(f"() => {WS}.openPage('https://example.com/')")
    home = page.evaluate(f"() => {WS}.activeSpace.name")
    here = page.evaluate(f"() => {WS}.activeSpace.root.replace(/\\/+$/, '')")
    web = page.evaluate(f"() => {WS}.tabs.find((one) => one.kind === 'web').shown")
    shown(page)
    dropped(page, "Brief", "Work one", "Escape")
    lives(page, "Brief", home, f"{here}/Brief.md", "Escape at the question")
    dropped(page, "Brief", "Work one", "Move the file too")
    lives(page, "Brief", "Work", "/Work/Brief.md", "its file moved too")
    page.keyboard.press("Control+z")
    lives(page, "Brief", home, f"{here}/Brief.md", "Ctrl+Z")
    page.keyboard.press("Control+Shift+z")
    lives(page, "Brief", "Work", "/Work/Brief.md", "Ctrl+Shift+Z")
    dropped(page, "Plan", "Work one", "Move the file too")
    page.locator(".toast p", has_text="Not moved").wait_for()
    lives(page, "Plan", home, f"{here}/Plan.md", "a name taken there")
    theirs = page.evaluate(
        "async () => window.ordenApp.workspace.noteText(`${window.ordenApp.workspace.spaces.find((one) => one.name === 'Work').root.replace(/\\/+$/, '')}/Plan.md`)"
    )
    DRIVE.check(theirs == "theirs\n", f"a refused move wrote over the note there: {theirs!r}")
    DRIVE.check("Words about Plan" in file(page, "Plan.md"), "a refused move took the words of the note here")
    dropped(page, "Plan", "Work one", "Only the tab")
    lives(page, "Plan", "Work", f"{here}/Plan.md", "only its tab moved")
    dropped(page, web, "Work one", "")
    lives(page, web, "Work", "", "a page with no file moved")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, f"!({OPEN})", "the overview gone")
    page.evaluate(f"() => {WS}.close({WS}.tabs.find((one) => one.shown === 'Brief').id)")
    page.keyboard.press("Control+Shift+t")
    DRIVE.wait_for(
        page, f"{WS}.activeSpace.name === 'Work' && {WS}.active?.shown === 'Brief'", "a closed tab back in its own space"
    )
@DRIVE.part(**DESK)
def windows_and_spaces_on_the_canvas(page: Page) -> None:
    of_every_space(page)
    spaces(page, "Work", "Ideas")
    page.evaluate(
        f"() => {{ for (const one of ['Here one', 'Here two', 'Here gone']) {WS}.openBlank(one, `# ${{one}}`) }}"
    )
    shown(page)
    tidied(page)
    place(page, window("Here gone"))
    page.locator(window("Here gone")).hover()
    page.locator(f"{window('Here gone')} + .closer").click()
    page.locator(window("Here gone")).wait_for(state="detached")
    tidied(page)
    one, two = place(page, window("Here one")), place(page, window("Here two"))
    DRIVE.check(
        not page.evaluate(CROSSED), f"tidied, windows of two spaces lie on each other: {page.evaluate(CROSSED)}"
    )
    page.mouse.move(700, 500)
    page.mouse.wheel(0, 400)
    smaller = place(page, window("Here two"))
    DRIVE.check(
        abs(smaller[0] - 700) + abs(smaller[1] - 500) < abs(two[0] - 700) + abs(two[1] - 500), "the wheel did not zoom out"
    )
    page.mouse.wheel(0, -400)
    one, two = place(page, window("Here one")), place(page, window("Here two"))
    page.keyboard.down("Control")
    page.mouse.click(*one)
    page.mouse.click(*two)
    page.keyboard.up("Control")
    carry(page, one, (one[0] + 50, one[1] + 80), drop=False)
    moved = [place(page, window(name)) for name in ("Here one", "Here two")]
    page.mouse.up()
    went = [(at[0] - was[0], at[1] - was[1]) for at, was in zip(moved, (one, two))]
    DRIVE.check(
        went[0][1] > 40 and abs(went[0][0] - went[1][0]) + abs(went[0][1] - went[1][1]) < 6, f"two chosen windows did not move together: {went}"
    )
    tidied(page)
    place(page, window("Work one"))
    name = page.locator("[data-space-name]", has_text="Work").bounding_box()
    ideas = place(page, window("Ideas one"))
    was = place(page, window("Work one"))
    assert name
    carry(page, (name["x"] + name["width"] / 2, name["y"] + name["height"] / 2), ideas)
    now = place(page, window("Work one"))
    DRIVE.check(abs(now[0] - was[0]) + abs(now[1] - was[1]) > 30, "a space did not move with its name")
    DRIVE.check(
        not page.evaluate(CROSSED), f"carried, windows of two spaces lie on each other: {page.evaluate(CROSSED)}"
    )
def split(page: Page, name: str, of: str) -> None:
    page.evaluate(
        "([name, of]) => { const ws = window.ordenApp.workspace; const by = (one) => ws.tabs.find((tab) => tab.shown === one);"
        " ws.dropTab(by(name).id, { kind: 'pane', paneId: by(of).paneId, zone: 'right' }) }",
        [name, of],
    )
def together(name: str, other: str) -> str:
    return f"new Set({WS}.tabs.filter((tab) => ['{name}', '{other}'].includes(tab.shown)).map((tab) => tab.paneId)).size === 1"
@DRIVE.part(**DESK)
def a_window_goes_to_the_pane_whose_ground_takes_it(page: Page) -> None:
    of_every_space(page)
    spaces(page, "Work")
    page.evaluate(
        "async () => { const ws = window.ordenApp.workspace; const home = ws.activeSpaceId;"
        " await ws.showSpace(ws.spaces.find((one) => one.name === 'Work').id); window.home = home }"
    )
    split(page, "Work two", "Work one")
    page.evaluate(
        f"async () => {{ await {WS}.showSpace(window.home); for (const one of ['Left', 'Right']) {WS}.openBlank(one, `# ${{one}}`) }}"
    )
    split(page, "Right", "Left")
    moves = page.evaluate(
        f"() => {{ {WS}.activate({WS}.tabs.find((one) => one.shown === 'Left').id); {WS}.openPage('https://example.com/');"
        f" return {WS}.tabs.find((one) => one.kind === 'web').shown }}"
    )
    shown(page)
    tidied(page)
    place(page, window("Right"))
    for name, onto in ((moves, "Right"), (moves, "Work one"), ("Work two", "Work one"), ("Right", "Left")):
        start, end = place(page, window(name)), place(page, window(onto))
        if name == "Work two":
            page.keyboard.down("Control")
            page.mouse.click(*end)
            page.mouse.click(*start)
            page.keyboard.up("Control")
            end = (start[0] - 60, start[1] + 40)
        carry(page, start, end, drop=False)
        place(page, window(onto))
        lying = page.evaluate(GROUNDS)
        DRIVE.check(
            lying["taking"] == 1 and not lying["crossed"] and not lying["outside"], f"{name} held over {onto}, the grounds are {lying}"
        )
        page.mouse.up()
        DRIVE.wait_for(page, together(name, onto), f"{name} in the pane of {onto}")
@DRIVE.part(viewport={"width": 390, "height": 844}, has_touch=True)
def a_finger_moves_the_overview_of_a_phone(page: Page) -> None:
    more = f"() => {{ for (let n = 0; n < 16; n++) {WS}.openBlank(`Sheet ${{n}}`, `# Sheet ${{n}}`) }}"
    page.evaluate(more)
    shown(page)
    one, two = place(page, window("Sheet 9")), place(page, window("Sheet 8"))
    ck.fingers(page, (one, (one[0], one[1] - 150)))
    DRIVE.check(page.evaluate(f"() => {OPEN}"), "a finger moved over the overview opened a tab")
    went = [place(page, window(name))[1] - was[1] for name, was in (("Sheet 9", one), ("Sheet 8", two))]
    DRIVE.check(went[0] < -120 and abs(went[0] - went[1]) < 3, f"a finger moved a window and not the overview: {went}")
    one, two = place(page, window("Sheet 9")), place(page, window("Sheet 8"))
    ck.touch(page, "touchStart", one)
    until = page.evaluate("() => performance.now() + 300")
    DRIVE.wait_for(page, f"performance.now() > {until}", "a finger held")
    for step in range(1, 9):
        ck.touch(page, "touchMove", (one[0], one[1] + step * 10))
    held = place(page, window("Sheet 9"))[1] - one[1]
    ck.touch(page, "touchEnd")
    DRIVE.check(held > 40, f"a window under a held finger did not come along: {held}")
    shown(page, False)
    page.evaluate(more)
    shown(page)
    place(page, window("Sheet 9"))
    wide = page.evaluate("() => document.querySelector('.canvas .window').getBoundingClientRect().width")
    DRIVE.check(wide > 95, f"with many tabs, one of them moved by hand, a window on a phone is {wide} px wide")
raise SystemExit(DRIVE.play("the overview opens over anything, and what is moved in it is never lost"))
