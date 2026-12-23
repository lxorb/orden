import json
from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, carry, choose, file, front_is, middle, opened, spot, tree, write

DRIVE = Drive(__file__)
SITE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'/%3E"
FILES = {
    "Plan.md": "# Plan\n\nWhat we are doing.\n",
    "Docs.url": f"[InternetShortcut]\nURL=https://svelte.dev/\nOrden-Icon={SITE}\n",
    "Paper.pdf": "%PDF-1.4\n%%EOF\n",
    "Board.canvas": '{"nodes":[],"edges":[]}',
    "Loose.md": "# Loose\n\nNever kept.\n",
    "Reading/Chapter.md": "# Chapter\n\nWords.\n",
}
TILES = {"Plan": "Plan.md", "Docs": "Docs.url", "Paper.pdf": "Paper.pdf", "Board": "Board.canvas"}
LISTED = "[...document.querySelectorAll('aside .row[data-path]')].map((one) => one.dataset.path.split('/').pop())"
KEPT = f"{WS}.bookmarks.list.map((one) => one.path)"
TILE = ".tiles .tile"
TABS = {
    "Alpha.md": f"async () => {{ await {WS}.openEntry({WS}.files.find((one) => one.name === 'Alpha.md').path, {{}}) }}",
    "Draft.md": f"() => {{ {WS}.openUnsaved('note', '# Draft\\n\\nwords') }}",
    "New tab.url": f"() => {{ {WS}.openWebsite(); {WS}.active.address = 'https://example.com/a' }}",
    "Server.term": f"() => {{ {WS}.openUnsaved('terminal', JSON.stringify({{ v: 1, machine: 'm1', session: 's1' }}), 'Server') }}",
    "Untitled.canvas": f"() => {WS}.newCanvas()",
}
FACES = """
() => Object.fromEntries([...document.querySelectorAll('.tiles .tile, .bookmarks .row')].map((one) => [
  one.getAttribute('aria-label') ?? one.querySelector('.orden-row-label').textContent,
  one.querySelector('.orden-tile-letter') ? 'letter' : one.querySelector('img') ? 'picture' : one.querySelector('svg')?.innerHTML ?? 'none',
]))
"""
def row(at: str) -> str:
    return f"aside .row[data-path$='/{at}']"
def keep(page: Page, *names: str, folder: bool = False) -> None:
    page.evaluate(
        "([names, folder]) => { const ws = window.ordenApp.workspace; const root = ws.activeSpace.root.replace(/\\/+$/, '');"
        " for (const name of names) ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: `${root}/${name}`, is_dir: folder })) }",
        [list(names), folder],
    )
def keeps(page: Page, wanted: list[str], what: str) -> None:
    said = json.dumps(wanted, separators=(",", ":"))
    shown = f"document.querySelectorAll('{TILE}').length === {len(wanted)}"
    DRIVE.waited(page, f"JSON.stringify({KEPT}) === '{said}' && {shown}", f"{what}: {said} kept", 10)
def listed(page: Page, name: str, on: bool, what: str) -> None:
    DRIVE.waited(
        page, f"{LISTED}.includes('{name}') === {json.dumps(on)}", f"{what}: {name} {'in' if on else 'out of'} the list", 10
    )
def again(page: Page) -> None:
    page.reload()
    DRIVE.ready(page)
    tree(page)
@DRIVE.part(**DESK)
def in_the_tiles_or_in_the_list(page: Page) -> None:
    write(page, FILES)
    tree(page)
    keep(page, *TILES.values())
    keeps(page, list(TILES.values()), "kept")
    for name in TILES.values():
        listed(page, name, False, "kept")
    listed(page, "Loose.md", True, "never kept")
    page.keyboard.press("Control+k")
    page.keyboard.type("Plan")
    page.locator("[role=option]", has_text="Plan").first.wait_for()
    page.keyboard.press("Escape")
    page.locator(f"{TILE}[aria-label=Plan]").dblclick()
    page.locator(f"{TILE}.is-front[aria-label=Plan]").wait_for()
    page.locator(row("Loose.md")).dblclick()
    front_is(DRIVE, page, "Loose", "a note of the list")
    page.locator(f"{TILE}.is-front").wait_for(state="detached")
    for name, at in TILES.items():
        page.locator(f'{TILE}[aria-label="{name}"]').click(button="right")
        choose(page, "Remove from Essentials")
        listed(page, at, True, "let go of")
    keeps(page, [], "every one let go of")
@DRIVE.part(**DESK)
def files_dragged_in_and_tiles_out(page: Page) -> None:
    write(page, {"Work/Gamma.md": "# Gamma\n\nWords.\n"})
    opened(DRIVE, page, "Alpha", "Beta")
    tree(page)
    page.evaluate(f"() => {WS}.device.expand({WS}.activeSpace.root.replace(/\\/+$/, '') + '/Work')")
    page.locator(row("Work/Gamma.md")).wait_for()
    start = middle(page, row("Alpha.md"))
    head = page.locator("aside:not(.right) .head").first.bounding_box()
    assert head
    carry(page, start, (head["x"] + 40, head["y"] + head["height"] - 2), drop=False)
    page.locator(".tiles").wait_for()
    page.mouse.move(*middle(page, ".tiles"), steps=8)
    page.mouse.up()
    keeps(page, ["Alpha.md"], "dragged in")
    listed(page, "Alpha.md", False, "dragged in")
    page.keyboard.press("Control+z")
    keeps(page, [], "undone")
    listed(page, "Alpha.md", True, "undone")
    page.keyboard.press("Control+Shift+z")
    keeps(page, ["Alpha.md"], "done again")
    page.locator(TILE).drag_to(page.locator(row("Work")))
    keeps(page, [], "dropped on a folder")
    page.locator(row("Work/Alpha.md")).wait_for()
    page.keyboard.press("Control+z")
    keeps(page, ["Alpha.md"], "the move undone")
    page.locator(row("Work/Alpha.md")).wait_for(state="detached")
    page.locator(row("Beta.md")).click()
    page.locator(row("Work/Gamma.md")).click(modifiers=["Alt"])
    page.locator(row("Beta.md")).drag_to(page.locator(".tiles"))
    DRIVE.waited(
        page, f"{KEPT}.length === 3 && document.querySelectorAll('{TILE}').length === 3", "two dragged in at once", 10
    )
    page.keyboard.press("Control+z")
    keeps(page, ["Alpha.md"], "both undone at once")
def lifted(page: Page, name: str) -> tuple[float, float]:
    before = page.evaluate(f"() => {WS}.activeTabId")
    page.evaluate(TABS[name])
    DRIVE.wait_for(page, f"{WS}.activeTabId !== {before!r}", f"the tab of {name}")
    DRIVE.settled(page)
    return spot(page, page.evaluate(f"() => {WS}.active.shown"))
@DRIVE.part(**DESK)
def tabs_dragged_in(page: Page) -> None:
    write(page, {f"{name}.md": f"# {name}\n\nWords.\n" for name in ("Alpha", "Beta", "Gamma", "Work/Deep")})
    tree(page)
    kept: list[str] = []
    for name in TABS:
        start = lifted(page, name)
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(start[0] - 10, start[1] + 60, steps=8)
        page.locator(".tiles").wait_for()
        if kept:
            x, y = middle(page, f"{TILE}[data-at='0']")
            page.mouse.move(x - 12, y, steps=12)
        else:
            page.mouse.move(*middle(page, ".tiles"), steps=12)
        DRIVE.settled(page)
        page.mouse.up()
        kept.insert(0, name)
        keeps(page, kept, f"the tab of {name}")
    again(page)
    keeps(page, kept, "after a reload")
    page.evaluate(TABS["Draft.md"].replace("Draft", "Later"))
    carry(page, spot(page, "Later"), middle(page, row("Work")))
    DRIVE.waited(
        page, f"{WS}.files.some((one) => one.path.endsWith('/Work/Later.md'))", "an unsaved tab saved in the folder it is dropped on", 10
    )
    DRIVE.check("words" in file(page, "Work/Later.md"), "the unsaved tab's words are not in its file")
    keeps(page, kept, "a drop on a folder")
    x, y = middle(page, f"{TILE}[data-at='4']")
    carry(page, middle(page, f"{TILE}[data-at='0']"), (x + 12, y))
    kept.append(kept.pop(0))
    keeps(page, kept, "the first tile after the last")
    at = kept.index("Alpha.md")
    page.locator(f"{TILE}[data-at='{at}']").drag_to(page.locator("[data-strip]").first)
    mine = f"{WS}.tabs.filter((one) => one.essential === null && one.path?.endsWith('/Alpha.md')).length === 1"
    DRIVE.waited(page, mine, "a tile dragged into the strip as one tab", 10)
    again(page)
    DRIVE.check(page.evaluate(f"() => {mine}"), "the tab made of a tile is gone after a reload")
def icon(page: Page, name: str) -> None:
    held = page.locator(".bookmarks .row", has_text=name) if name == "Reading" else page.locator(
        f'{TILE}[aria-label="{name}"]'
    )
    held.first.click(button="right")
    choose(page, "Choose an icon")
    page.locator(".sheet input.orden-field").wait_for()
@DRIVE.part(**DESK)
def icons(page: Page) -> None:
    write(page, FILES)
    tree(page)
    keep(page, *TILES.values())
    keep(page, "Reading", folder=True)
    page.locator(".bookmarks .row", has_text="Reading").wait_for()
    DRIVE.wait_for(page, f"document.querySelectorAll('{TILE}').length === 4", "the tiles")
    before = page.evaluate(FACES)
    DRIVE.check(before.get("Plan") == "letter" and before.get("Docs") == "picture", f"the faces at first: {before}")
    names = [*TILES, "Reading"]
    for name in names:
        icon(page, name)
        page.locator(".sheet input.orden-field").fill("rocket")
        page.locator('.sheet button[aria-label="rocket"]:has(svg)').first.click()
        page.locator(".sheet").wait_for(state="detached")
        DRIVE.waited(page, f"({FACES})()[{json.dumps(name)}]?.startsWith('<')", f"{name} to wear the rocket", 10)
    DRIVE.check("rocket" in file(page, "Docs.url"), "the page's icon is not in its file")
    again(page)
    worn = f"(() => {{ const seen = ({FACES})(); return {json.dumps(names)}.every((one) => seen[one]?.startsWith('<')) }})()"
    DRIVE.waited(page, worn, "every chosen icon after a reload", 10)
    for name in names:
        icon(page, name)
        page.locator(".sheet button", has_text="Remove icon").click()
        page.locator(".sheet").wait_for(state="detached")
    bare = "Object.entries(" + json.dumps(before) + f").every(([name, face]) => ({FACES})()[name] === face)"
    DRIVE.waited(page, bare, "every icon put down again", 10)
raise SystemExit(DRIVE.play("a file is in the Essentials or in the list, and goes between them by hand"))
