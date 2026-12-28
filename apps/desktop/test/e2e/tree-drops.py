import re
from typing import Any
import kit
from harness import Drive, say
from tree_kit import SHEET, SPACES, STILL, SWITCHER, choose, drag, files, go, holds, lift, menu, over, row, write
from tabs_kit import WS, carry, middle, tab

DRIVE = Drive(__file__)
MANY = {"Alpha.md": "a\n", "Lark.md": "l\n", "Wren.md": "w\n", "Docs/Lore.md": "lore\n", "Docs/Orga.md": "orga\n"}
ADD_WORK = """async () => {
  const ws = window.ordenApp.workspace
  const home = ws.activeSpaceId
  await ws.addSpace('Work')
  await ws.showSpace(home)
}"""
KEEP_DOCS = """async () => {
  const ws = window.ordenApp.workspace
  const at = (name) => `${ws.activeSpace.root.replace(/\\/$/, '')}/${name}`
  ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: at('Docs'), is_dir: true }))
  for (const name of ['Alpha.md', 'Plan.md']) {
    await ws.openEntry(at(name), { activate: true })
    ws.keep(ws.activeTabId)
  }
}"""
def side(page: Any) -> tuple[float, float]:
    pane = page.locator("[data-pane]").first.bounding_box()
    return pane["x"] + pane["width"] - 20, pane["y"] + pane["height"] / 2
ORDER = """() => [...document.querySelectorAll('aside .row[data-path]')]
  .sort((one, two) => one.getBoundingClientRect().top - two.getBoundingClientRect().top)
  .map((one) => one.dataset.path.split('/').pop())"""
def onto_work(page: Any, source: Any) -> None:
    lift(page, source)
    over(page, page.locator(SWITCHER))
    page.locator(SPACES).wait_for()
    over(page, page.locator(f"{SPACES} .orden-row-line").filter(has_text="Work"))
    page.locator(f"{SPACES} .orden-row-line .is-drop").filter(has_text="Work").wait_for()
def in_work(page: Any, want: list[str], left: list[str], what: str) -> None:
    page.locator(SPACES).wait_for(state="detached")
    holds(DRIVE, page, left, f"{what}, Notes")
    go(DRIVE, page, "Work")
    holds(DRIVE, page, want, f"{what}, Work")
    go(DRIVE, page, "Notes")
@DRIVE.part(**kit.DESK)
def beside(page) -> None:
    write(page, MANY, "Docs")
    row(page, "Docs/Orga.md").wait_for()
    drag(page, row(page, "Wren.md"), row(page, "Alpha.md"), 0.04)
    before = "const all = ({0})(); return all.indexOf('Wren.md') === all.indexOf('Alpha.md') - 1"
    DRIVE.waited(page, f"() => {{ {before.format(ORDER)} }}", "Wren let go of above Alpha to stand there")
    DRIVE.wait_for(page, STILL, "the rows to stand")
    drag(page, row(page, "Docs/Lore.md"), row(page, "Lark.md"), 0.9)
    want = [one for one in (*MANY, "Lore.md", "Read me.md") if one != "Docs/Lore.md"]
    holds(DRIVE, page, want, "a note let go of beside a row of the top")
    DRIVE.wait_for(page, STILL, "the rows to stand again")
    drag(page, row(page, "Lark.md"), row(page, "Alpha.md"))
    want = [one for one in want if one not in ("Alpha.md", "Lark.md")]
    holds(DRIVE, page, [*want, "Alpha/Alpha.md", "Alpha/Lark.md"], "a note let go of on another, moved and not copied")
@DRIVE.part(**kit.DESK)
def quick(page) -> None:
    write(page, {"Plan.md": "p\n", "Spare.md": "s\n", "Old/Deep.md": "d\n", "Parts.md": "## First\n\none\n\n## Second\n\ntwo\n"}, "Old")
    def at_once(source: Any, target: Any) -> None:
        source.hover()
        start, end = source.bounding_box(), target.bounding_box()
        page.mouse.down()
        page.mouse.move(start["x"] + start["width"] / 2 + 6, start["y"] + start["height"] / 2 + 2)
        page.mouse.move(end["x"] + end["width"] / 2, end["y"] + end["height"] / 2)
        page.mouse.up()
    menu(page, "Plan.md", "Archive")
    page.locator(".archive-head").wait_for()
    DRIVE.wait_for(page, STILL, "the list to stand")
    at_once(row(page, "Spare.md"), page.locator(".archive-head"))
    row(page, "Spare.md").wait_for(state="detached")
    at_once(row(page, "Old/Deep.md"), page.locator("aside [data-space-rest]"))
    DRIVE.waited(page, "window.ordenApp.workspace.files.some((one) => one.path === '/Notes/Deep.md')", "a row let go of on the bare list")
    DRIVE.open_note(page, "Parts")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    heading = page.locator("aside .row.heading")
    heading.filter(has_text="Second").wait_for()
    DRIVE.wait_for(page, STILL, "the outline to stand")
    at_once(heading.filter(has_text="Second"), heading.filter(has_text="First"))
    moved = "() => { const text = document.querySelector('.cm-content').innerText; return text.indexOf('Second') < text.indexOf('First') }"
    DRIVE.waited(page, moved, "a section let go of above another")
@DRIVE.part(bare=True)
def before_the_code(browser) -> None:
    page = DRIVE.page(browser, **kit.DESK)
    held: list[Any] = []
    page.route(re.compile(r"/(carrying|essentials\.svelte|tree-lift)-[^/]+\.js$"), held.append)
    DRIVE.open(page)
    write(page, {**MANY, "Plan.md": "p\n"}, "Docs")
    page.evaluate(KEEP_DOCS)
    kept = page.locator(".bookmarks .list .row")
    kept.wait_for()
    DRIVE.wait_for(page, STILL, "the list to stand")
    start = files(page)
    page.evaluate(f"() => {{ {WS}.openUnsaved('note', '# Draft\\n\\nwords') }}")
    page.locator(tab("Draft")).wait_for()
    carry(page, middle(page, tab("Draft")), middle(page, "aside .row[data-path$='/Docs']"))
    lifted, let_go = middle(page, tab("Plan")), side(page)
    carry(page, lifted, let_go)
    drag(page, row(page, "Alpha.md"), kept)
    drag(page, row(page, "Lark.md"), row(page, "Docs"))
    x, y = middle(page, "aside .row[data-path$='/Wren.md']")
    to = middle(page, "aside .row[data-path$='/Docs']")
    touches = page.context.new_cdp_session(page)
    def touch(kind: str, *points: tuple[float, float]) -> None:
        touches.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y} for x, y in points]})
    touch("touchStart", (x, y))
    page.locator(".row.carried").wait_for()
    touch("touchMove", to)
    touch("touchEnd")
    names = {one.request.url.split("/")[-1].split("-")[0] for one in held}
    DRIVE.check(names == {"carrying", "essentials.svelte", "tree"}, f"the drops came before their code: {names}")
    holds(DRIVE, page, start, "nothing moved yet")
    for one in held:
        one.continue_()
    want = [one for one in start if one not in ("Lark.md", "Wren.md")]
    holds(DRIVE, page, [*want, "Docs/Draft.md", "Docs/Lark.md", "Docs/Wren.md"], "a tab, a row by mouse and one by finger, in the folder they were let go of on")
    DRIVE.waited(page, f"{WS}.bookmarks.list.map((one) => one.path).join() === 'Alpha.md,Docs'", "a row kept beside the essential it was let go of on")
    if not DRIVE.waited(page, f"{WS}.panes.count === 2 && {WS}.active?.shown === 'Plan'", "a tab let go of at the side, there"):
        stood = page.evaluate(f"() => ({{ panes: {WS}.panes.count, active: {WS}.active?.shown, tabs: {WS}.tabs.map((one) => one.shown) }})")
        say(f"lifted at {lifted}, let go of at {let_go}: {stood}")
    page.close()
@DRIVE.part(**kit.DESK)
def spaces(page) -> None:
    write(page, {"Plan.md": "the plan\n", "Draft.md": "a draft\n", "Trip/Map.md": "the map\n"})
    page.evaluate(ADD_WORK)
    start = files(page)
    onto_work(page, row(page, "Plan.md"))
    page.mouse.up()
    in_work(page, ["Plan.md"], [one for one in start if one != "Plan.md"], "a note dragged to Work")
    row(page, "Draft.md").focus()
    page.keyboard.press("Control+z")
    in_work(page, [], start, "the drag undone")
    onto_work(page, row(page, "Trip"))
    page.mouse.up()
    left = [one for one in start if one != "Trip/Map.md"]
    in_work(page, ["Trip/Map.md"], left, "a folder dragged to Work")
    onto_work(page, row(page, "Plan.md"))
    page.keyboard.press("Escape")
    page.mouse.up()
    in_work(page, ["Trip/Map.md"], left, "a drag ended with Escape")
    DRIVE.open_note(page, "Draft")
    onto_work(page, page.locator("[data-tab]").filter(has_text="Draft").first)
    page.mouse.up()
    page.get_by_role("button", name="Move the file too").click()
    page.locator(SPACES).wait_for(state="detached")
    DRIVE.wait_for(page, "window.ordenApp.workspace.tabs.some((one) => one.path === '/Work/Draft.md')", "the tab gone with its file")
    go(DRIVE, page, "Notes")
    in_work(page, ["Draft.md", "Trip/Map.md"], [one for one in left if one != "Draft.md"], "a tab dragged to Work")
@DRIVE.part(**kit.PHONE)
def phone(page) -> None:
    write(page, {"Plan.md": "the plan\n", "Trip/Map.md": "the map\n"})
    page.evaluate(ADD_WORK)
    page.evaluate("() => { window.ordenApp.workspace.panel = 'tree' }")
    start = files(page)
    touches = page.context.new_cdp_session(page)
    def touch(kind: str, x: float = 0, y: float = 0) -> None:
        points = [] if kind == "touchEnd" else [{"x": x, "y": y}]
        touches.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
    def spot(found: Any) -> tuple[float, float]:
        found.wait_for()
        DRIVE.wait_for(page, STILL, "the screen to stand")
        box = found.bounding_box()
        return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    def slide(x: float, y: float, to: float) -> None:
        for at in range(1, 11):
            touch("touchMove", x, y + (to - y) * at / 10)
            page.wait_for_timeout(20)
    x, y = spot(row(page, "Plan.md"))
    touch("touchStart", x, y)
    touch("touchMove", x + 40, y + 4)
    page.wait_for_timeout(900)
    DRIVE.check(not page.locator(".menu").count(), "a finger that moves first opened the row's menu")
    touch("touchEnd")
    row(page, "Plan.md").dispatch_event("contextmenu")
    choose(page, "Move")
    page.locator(".found-row").filter(has_text="Trip").first.tap()
    page.locator(SHEET).wait_for(state="detached")
    left = [one for one in start if one != "Plan.md"]
    holds(DRIVE, page, [*left, "Trip/Plan.md"], "a note moved with the finger's menu")
    page.evaluate("() => window.ordenApp.workspace.undoFileAction()")
    holds(DRIVE, page, start, "the move undone")
    x, y = spot(row(page, "Plan.md"))
    touch("touchStart", x, y)
    page.locator(".row.carried").wait_for()
    top = page.locator(SWITCHER).bounding_box()
    slide(x, y, top["y"] + top["height"] / 2)
    work = page.locator(f"{SPACES} .orden-row-line").filter(has_text="Work")
    down = spot(work)[1]
    slide(x, top["y"] + top["height"] / 2, down)
    work.locator(".is-drop").wait_for()
    touch("touchEnd")
    holds(DRIVE, page, left, "a note dragged to Work with a finger")
    gone = "async () => (await window.ordenApp.workspace.noteText('/Work/Plan.md').catch(() => ''))?.includes('the plan')"
    DRIVE.waited(page, gone, "the note in Work with its words")
raise SystemExit(DRIVE.play("what is dragged in the file list lands where it is let go of"))
