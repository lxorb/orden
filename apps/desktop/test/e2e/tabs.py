import json
from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, carry, front_is, middle, opened, spot, tab, tabs_are, tree, write

DRIVE = Drive(__file__)
NAMES = ["Alpha", "Beta", "Gamma", "Delta"]
BACK, ON = ".step >> nth=0", ".step >> nth=1"
STRIP = "document.querySelector('[data-strip]')"
ROOM = f"{STRIP}.scrollWidth - {STRIP}.clientWidth"
IN_VIEW = (
    "(() => { const strip = document.querySelector('[data-strip]').getBoundingClientRect();"
    " const one = document.querySelector('[data-strip] [aria-current=page]')?.getBoundingClientRect();"
    " return !!one && one.left >= strip.left - 1 && one.right <= strip.right + 1 })()"
)
CHOSEN = "[...document.querySelectorAll('.tab.chosen .label')].map((one) => one.textContent.trim()).sort().join(' ')"
NUMBERS = (
    "[...document.querySelectorAll('.numeral')].filter((one) => Number(getComputedStyle(one).opacity) > 0)"
    ".map((one) => one.textContent.trim()).join('')"
)
ON_ICONS = """(() => {
  const worn = [...document.querySelectorAll('.numeral')].map((one) => Math.round(parseFloat(one.style.translate)))
  const icons = [...document.querySelectorAll('[data-strip] button > .mark')].map((one) => Math.round(one.getBoundingClientRect().right))
  return worn.length > 0 && worn.join() === icons.join()
})()"""
PEOPLE = f"""(name) => {{
  const {{ rooms }} = window.ordenApp
  const at = {WS}.tabs.find((one) => one.shown === name).note.key
  rooms.heard(at, ['Ana', 'Bo'].map((name) => ({{ key: name, name }})))
}}"""
def peek(page: Page, name: str) -> None:
    page.evaluate(
        f"async (name) => {WS}.openEntry({WS}.files.find((one) => one.name === name + '.md').path, {{ preview: true }})", name
    )
    front_is(DRIVE, page, name, "peeked at")
def ways(page: Page, back: bool, on: bool, what: str) -> None:
    said = [page.locator(one).is_enabled() for one in (BACK, ON)]
    DRIVE.check(said == [back, on], f"{what}: back and forward stand {said}")
@DRIVE.part(**DESK)
def goes_back_and_forward(page: Page) -> None:
    write(page, {f"{name}.md": f"# {name}\n\nWords.\n" for name in ("First", "Second", "Third", "Daily")})
    for name in ("First", "Second", "Third"):
        peek(page, name)
    ways(page, True, False, "at the end")
    page.locator(BACK).click()
    front_is(DRIVE, page, "Second", "one step back")
    ways(page, True, True, "in the middle")
    page.locator(BACK).click()
    front_is(DRIVE, page, "First", "two steps back")
    ways(page, False, True, "at the start")
    page.locator(".cm-content:visible").first.click()
    page.keyboard.press("Alt+ArrowRight")
    front_is(DRIVE, page, "Second", "forward by key")
    peek(page, "Daily")
    ways(page, True, False, "on another way")
    page.locator(BACK).click(button="right")
    page.locator(".rows .orden-row").first.wait_for()
    said = [one.strip() for one in page.locator(".rows .orden-row").all_inner_texts()]
    DRIVE.check(said == ["Second", "First"], f"behind the back arrow lie {said}")
    page.locator(".rows .orden-row", has_text="First").click()
    front_is(DRIVE, page, "First", "chosen behind the back arrow")
@DRIVE.part(**DESK)
def presses_and_keys(page: Page) -> None:
    opened(DRIVE, page, *NAMES)
    for name in NAMES:
        page.mouse.move(640, 500)
        page.mouse.click(*spot(page, name))
        front_is(DRIVE, page, name, "a click on its tab")
    tabs_are(DRIVE, page, [NAMES], "a click on a tab closes none")
    page.mouse.click(*spot(page, "Beta"))
    page.keyboard.press("Alt+Shift+D")
    tabs_are(DRIVE, page, [["Alpha", "Beta", "Beta", "Gamma", "Delta"]], "Alt+Shift+D puts a copy right after")
    page.keyboard.press("Control+w")
    tabs_are(DRIVE, page, [NAMES], "Ctrl+W closes the copy")
    page.mouse.click(*spot(page, "Delta"))
    page.keyboard.press("Control+Tab")
    page.keyboard.press("Control+Shift+Tab")
    front_is(DRIVE, page, "Delta", "Ctrl+Tab and back")
@DRIVE.part(bare=True)
def the_cross_and_the_scroll(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script("localStorage.setItem('orden:icon-tabs', 'no')")
    DRIVE.open(page)
    opened(DRIVE, page, "One", "Two", "Six", "Ten")
    page.locator(tab("One")).hover()
    cross = middle(page, "[data-strip] .shut")
    page.mouse.click(*cross)
    tabs_are(DRIVE, page, [["Two", "Six", "Ten"]], "the cross closes its tab")
    page.mouse.click(*cross)
    tabs_are(DRIVE, page, [["Six", "Ten"]], "a second press in the same place closes the next")
    page.mouse.wheel(0, 400)
    DRIVE.settled(page)
    DRIVE.check(
        page.evaluate(f"() => {ROOM} <= 0 && {STRIP}.scrollLeft === 0"), "a strip with every tab in view scrolls"
    )
    many = [f"Note {at:03d}" for at in range(140)]
    page.evaluate(f"(names) => {{ for (const one of names) {WS}.openBlank(one, `# ${{one}}`) }}", many)
    DRIVE.waited(page, f"{ROOM} > 0", "140 tabs to need more room than the strip has", 10)
    if not DRIVE.waited(page, IN_VIEW, "the last tab opened in view", 10):
        DRIVE.say(
            f"the strip is {page.evaluate(f'() => {STRIP}.scrollLeft')} px along of {page.evaluate(f'() => {ROOM}')}"
        )
    page.mouse.move(*middle(page, "[data-strip]"))
    page.mouse.wheel(0, -20000)
    DRIVE.waited(page, f"{STRIP}.scrollLeft === 0", "the wheel to reach the first tab", 10)
    page.mouse.click(*spot(page, "Note 001"))
    front_is(DRIVE, page, "Note 001", "a tab scrolled back to")
    page.evaluate(f"() => {WS}.activate({WS}.tabs.find((one) => one.shown === 'Note 100').id)")
    DRIVE.waited(page, IN_VIEW, "a tab far away in view once in front", 10)
@DRIVE.part(**DESK)
def several_at_once(page: Page) -> None:
    opened(DRIVE, page, *NAMES)
    page.locator(tab("Alpha")).click()
    for name in ("Gamma", "Delta"):
        page.locator(tab(name)).click(modifiers=["Control"])
    DRIVE.waited(page, f"{CHOSEN} === 'Alpha Delta Gamma'", "three tabs chosen by Ctrl and a click", 10)
    page.locator(tab("Gamma")).click(button="right")
    page.locator('[role=menu][aria-label="3 tabs"]').wait_for()
    page.keyboard.press("Escape")
    page.locator("[role=menu]").wait_for(state="detached")
    start = spot(page, "Gamma")
    carry(page, start, (middle(page, "[data-strip] .new")[0] - 8, start[1]))
    tabs_are(DRIVE, page, [["Beta", "Alpha", "Gamma", "Delta"]], "the three carried together")
    page.evaluate(f"() => {WS}.split('row', {WS}.tabs.find((one) => one.shown === 'Beta').id)")
    DRIVE.wait_for(page, "document.querySelectorAll('[data-strip]').length === 2", "a second pane")
    before = page.evaluate(
        "() => [...document.querySelectorAll('[data-strip]')].map((one) => one.querySelectorAll('.pick').length)"
    )
    held = before.index(max(before))
    page.mouse.click(*spot(page, "Alpha", held))
    page.keyboard.down("Control")
    for name in ("Gamma", "Delta"):
        page.mouse.click(*spot(page, name, held))
    page.keyboard.up("Control")
    strip = page.locator("[data-strip]").nth(1 - held).bounding_box()
    assert strip
    carry(page, spot(page, "Gamma", held), (strip["x"] + strip["width"] - 60, strip["y"] + strip["height"] / 2))
    together = f"{WS}.panes.all.some((pane) => {WS}.tabsIn(pane.id).map((one) => one.shown).slice(-3).join() === 'Alpha,Gamma,Delta')"
    DRIVE.waited(page, together, "the three in the other pane together", 10)
    names = f"JSON.stringify({WS}.panes.all.map((pane) => {WS}.tabsIn(pane.id).map((one) => one.shown)))"
    whole = page.evaluate(f"() => {names}")
    page.keyboard.press("Control+w")
    DRIVE.waited(
        page, f"!{WS}.tabs.some((one) => 'Alpha Gamma Delta'.includes(one.shown))", "Ctrl+W to close all three", 10
    )
    page.keyboard.press("Control+Shift+t")
    DRIVE.waited(
        page, f"{names} === {json.dumps(whole)}", "one Ctrl+Shift+T to bring all three back where they were", 10
    )
def hint(page: Page, selector: str, wanted: str) -> None:
    page.mouse.move(640, 500)
    page.locator("[role=tooltip]").wait_for(state="detached")
    page.locator(selector).first.hover()
    said = (
        "[...document.querySelectorAll('[role=tooltip]')].map((tip) => [tip.querySelector('.label')?.textContent.trim(),"
        " [...tip.querySelectorAll('kbd')].map((one) => one.textContent).join('+')].join(' ').trim()).join('|')"
    )
    if not DRIVE.waited(page, f"{said} === {json.dumps(wanted)}", f"{selector} to say {wanted!r}", 5):
        DRIVE.say(page.evaluate(f"() => {said}"))
@DRIVE.part(**DESK)
def hints_and_numbers(page: Page) -> None:
    opened(DRIVE, page, *NAMES)
    tree(page)
    side = '[data-side-toggle="left"]'
    hint(page, "[data-strip] .new", "New tab Ctrl+T")
    hint(page, side, "Hide left sidebar Ctrl+B")
    page.evaluate("() => window.ordenApp.shortcuts.set('app.sidebar', 'Mod-Alt-j')")
    hint(page, side, "Hide left sidebar Ctrl+Alt+J")
    page.evaluate(
        "() => { for (const id of ['app.sidebar', 'app.sidebar.alt']) window.ordenApp.shortcuts.set(id, null) }"
    )
    hint(page, side, "Hide left sidebar")
    page.mouse.move(*spot(page, "Beta"), steps=4)
    card = page.locator(".orden-bubble.card")
    card.filter(has_text="Beta").wait_for()
    page.mouse.move(*spot(page, "Gamma"), steps=4)
    card.filter(has_text="Gamma").wait_for()
    page.evaluate(PEOPLE, "Delta")
    for part, says in ((".here", "Ana, Bo"), (".shut", "Close")):
        page.locator(".tab.active .pick > .mark").hover()
        card.filter(has_text="Delta").wait_for()
        DRIVE.waited(page, "!document.querySelector('[role=tooltip]')", "no tip beside the card", 5)
        page.locator(f".tab.active {part}").hover()
        page.locator("[role=tooltip]", has_text=says).wait_for()
        DRIVE.waited(page, "!document.querySelector('.orden-bubble.card')", f"no card beside {says!r}", 5)
    page.mouse.move(640, 500, steps=4)
    card.wait_for(state="detached")
    page.locator(".cm-content:visible").first.click()
    page.keyboard.down("Alt")
    DRIVE.waited(page, f"{NUMBERS} === '1230'", "the numbers while Alt is held", 5)
    DRIVE.waited(page, ON_ICONS, "each number at the icon of its tab", 5)
    for digit, name in (("2", "Beta"), ("0", "Delta"), ("1", "Alpha")):
        page.keyboard.press(digit)
        front_is(DRIVE, page, name, f"Alt+{digit}")
        DRIVE.waited(page, f"{NUMBERS} === '1230'", f"the numbers after Alt+{digit}", 5)
    page.keyboard.up("Alt")
    DRIVE.waited(page, f"{NUMBERS} === ''", "the numbers gone with Alt", 5)
MARKS = """
() => {
  const drawn = (at) => at?.querySelector('.mark img')?.getAttribute('src') ?? at?.querySelector('.mark svg')?.innerHTML ?? null
  return {
    tabs: Object.fromEntries([...document.querySelectorAll('[data-strip] .pick')].map((one) => [one.getAttribute('aria-label'), drawn(one)])),
    rows: Object.fromEntries([...document.querySelectorAll('aside .row[data-path]')].map((one) => [one.querySelector('.orden-row-label')?.textContent, drawn(one)])),
  }
}
"""
@DRIVE.part(**DESK)
def marks(page: Page) -> None:
    site = f"{DRIVE.origin}/icon-256.png"
    write(page, {
        "Plan.md": "---\nicon: rocket\n---\n\n# Plan\n\nWords.\n",
        "Road.canvas": '{"nodes":[],"edges":[]}',
        "Site.url": f"[InternetShortcut]\r\nURL=https://example.com/\r\nTitle=Site\r\nOrden-Icon={site}\r\n",
    })
    tree(page)
    page.evaluate(
        f"async () => {{ for (const name of ['Plan.md', 'Road.canvas']) {{ await {WS}.openEntry({WS}.files.find((one) => one.name === name).path,"
        f" {{ activate: true }}); {WS}.keep({WS}.activeTabId) }} {WS}.openGraph() }}"
    )
    DRIVE.waited(
        page, f"(() => {{ const {{ tabs }} = ({MARKS})(); return tabs.Plan && tabs.Road && tabs.Plan !== tabs.Road }})()", "a mark on every tab", 10
    )
    seen = page.evaluate(MARKS)
    for name in ("Plan", "Road"):
        DRIVE.check(
            seen["tabs"].get(name) == seen["rows"].get(name), f"{name} wears one mark in the list and another on its tab"
        )
    DRIVE.check(
        None not in seen["tabs"].values(), f"a tab with no mark: {[one for one, mark in seen['tabs'].items() if not mark]}"
    )
    DRIVE.check(
        seen["rows"].get("Site") == site, f"a page kept with its site's icon wears {seen['rows'].get('Site')!r}"
    )
    page.evaluate(f"() => window.ordenApp.iconChoice.file({WS}.files.find((one) => one.name === 'Road.canvas').path)")
    page.locator(".sheet input.orden-field").fill("anchor")
    page.locator('.sheet button[aria-label="anchor"]:has(svg)').first.click()
    before = json.dumps(seen["rows"].get("Road"))
    same = f"(() => {{ const seen = ({MARKS})(); return seen.rows.Road !== {before} && seen.rows.Road === seen.tabs.Road }})()"
    DRIVE.waited(page, same, "a chosen icon on the row and on its tab", 10)
raise SystemExit(DRIVE.play("tabs go where they are sent, alone or several at once"))
