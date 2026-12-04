import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PLAN = """# The plan

A first paragraph nobody points at.

The paragraph that gets a bookmark of its own.

## Later

Something for later.
"""
OTHER = "# Other\n\nA second note.\n"
SEED = """
async ([plan, other]) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom(plan, root)
  await ws.noteFrom(other, root)
  await ws.loadTree()
  return ws.notes.map((one) => one.name)
}
"""
ROWS = """
() => [...document.querySelectorAll('.bookmarks .list .row')].map((row) => ({
  label: row.querySelector('.orden-row-label')?.textContent ?? '',
  note: row.querySelector('.orden-row-meta')?.textContent ?? null,
  tall: Math.round(row.getBoundingClientRect().height),
}))
"""
MENU = "() => [...document.querySelectorAll('.rows .orden-row')].map((row) => row.textContent.trim())"
TILES = "() => [...document.querySelectorAll('.tiles .tile')].map((one) => one.getAttribute('aria-label'))"
def fresh(browser: Browser, label: str, finger: bool = False, scheme: str = "light") -> Page:
    context = browser.new_context(
        viewport={"width": 1280, "height": 820} if not finger else {"width": 420, "height": 880},
        color_scheme=scheme,
        has_touch=finger,
        is_mobile=finger,
        **(
            {}
            if not finger
            else {
                "user_agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"
                " (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
            }
        ),
    )
    context.add_init_script("localStorage.setItem('orden:unload-tabs', 'yes')")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[{label}] page error: {error}"))
    page.on(
        "console",
        lambda message: wrong(f"[{label}] console error: {message.text}")
        if message.type == "error"
        else None,
    )
    DRIVE.open(page)
    say(f"[{label}] the space holds {page.evaluate(SEED, [PLAN, OTHER])}")
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name.startsWith('The plan'))
          await ws.openEntry(note.path, {})
          if (ws.panel !== 'tree') ws.showPanel('tree')
        }"""
    )
    wait_for(page, "window.orden && document.querySelector('.cm-content')", f"[{label}] the editor")
    page.wait_for_timeout(600)
    return page
def drive_old_groups(browser: Browser, scheme: str) -> None:
    label = f"old groups {scheme}"
    page = fresh(browser, label, scheme=scheme)
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          const path = (name) =>
            ws.bookmarks.forEntry({ path: ws.notes.find((one) => one.name === name).path, is_dir: false }).path
          ws.bookmarks.adopt(ws.activeSpace.root, [
            { kind: 'note', path: path('Other.md'), text: '' },
            { kind: 'group', path: 'g1', text: 'Work' },
            { kind: 'search', path: '', text: 'tea' },
            { kind: 'note', path: path('The plan.md'), text: '', parent: 'g1' },
            { kind: 'heading', path: path('The plan.md'), text: 'Later', parent: 'g1' },
          ], 'account')
          if (ws.panel !== 'tree') ws.showPanel('tree')
        }"""
    )
    page.wait_for_timeout(600)
    rows = page.evaluate(ROWS)
    tiles = page.evaluate(TILES)
    say(f"[{label}] tiles {json.dumps(tiles)}, rows {json.dumps(rows, ensure_ascii=False)}")
    if tiles != ["Other", "The plan"]:
        wrong(f"[{label}] a note from an old group is not a tile in its place: {tiles}")
    if [row["label"] for row in rows] != ["Later", "tea"]:
        wrong(f"[{label}] the rows of an old group did not take its place: {rows}")
    if page.evaluate("() => document.querySelectorAll('.bookmarks .twist').length"):
        wrong(f"[{label}] a group twist is still drawn")
    kept = page.evaluate("() => window.ordenApp.workspace.bookmarks.list")
    if any(one["kind"] == "group" or "parent" in one for one in kept):
        wrong(f"[{label}] a group is still kept: {kept}")
    page.locator(".tiles .tile").first.click()
    page.wait_for_timeout(500)
    page.locator(".tiles .tile").first.click(button="right")
    page.wait_for_timeout(400)
    menu = page.evaluate(MENU)
    say(f"[{label}] the tile menu: {json.dumps(menu, ensure_ascii=False)}")
    shot(page, f"01-no-groups-{scheme}")
    if any("group" in one.lower() for one in menu):
        wrong(f"[{label}] the menu still offers groups: {menu}")
    if "Unload tab" not in menu:
        wrong(f"[{label}] an open Essential does not offer Unload tab: {menu}")
    page.keyboard.press("Escape")
    page.context.close()
def drive_block(browser: Browser) -> None:
    page = fresh(browser, "block")
    line = page.locator(".cm-line", has_text="The paragraph that gets a bookmark").first
    line.hover()
    page.wait_for_timeout(250)
    line.locator(".orden-block-handle").click()
    page.wait_for_timeout(500)
    labels = page.evaluate(
        "() => [...document.querySelectorAll('.rows .orden-row')].map((row) => row.textContent.trim())"
    )
    say(f"[block] the menu: {json.dumps(labels[:8], ensure_ascii=False)}")
    shot(page, "10-the-menu")
    if not any("Add block to Essentials" in one for one in labels):
        wrong("the block's menu does not offer to bookmark it")
    page.locator(".rows .orden-row", has_text="Add block to Essentials").first.click()
    page.wait_for_timeout(600)
    kept = page.evaluate(
        """() => (window.ordenApp.workspace.bookmarks.list.find((one) => one.kind === 'block') ?? null)"""
    )
    say(f"[block] the bookmark: {json.dumps(kept, ensure_ascii=False)}")
    shot(page, "11-bookmarked")
    if not kept:
        wrong("pressing the row kept nothing")
    elif not kept["path"].startswith("The plan.md#^"):
        wrong(f"the bookmark does not point into the note: {kept['path']}")
    elif kept["text"] != "The paragraph that gets a bookmark of its own.":
        wrong(f"the bookmark cannot be read in a list: {kept['text']!r}")
    if "^" not in page.evaluate("() => window.orden.state.doc.toString()"):
        wrong("the block was not given a name to point at")
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name === 'Other.md')
          await ws.openEntry(note.path, {})
        }"""
    )
    page.wait_for_timeout(600)
    page.locator(".body .row", has_text="The paragraph that gets").first.click()
    page.wait_for_timeout(900)
    landed = page.evaluate(
        """() => ({
          note: window.ordenApp.workspace.active?.name ?? null,
          line: window.ordenApp.workspace.active?.line ?? null,
          marked: [...document.querySelectorAll('.cm-line.orden-landed')].map((one) =>
            one.textContent.trim().slice(0, 40),
          ),
        })"""
    )
    say(f"[block] where it landed: {json.dumps(landed, ensure_ascii=False)}")
    shot(page, "12-landed")
    if landed["note"] != "The plan.md":
        wrong(f"the bookmark did not open its note: {landed['note']}")
    if not landed["marked"]:
        wrong("nothing says which block it landed on")
    elif "The paragraph that gets a bookmark" not in landed["marked"][0]:
        wrong(f"the mark is on the wrong block: {landed['marked']}")
    page.wait_for_timeout(1600)
    if page.evaluate("() => document.querySelectorAll('.cm-line.orden-landed').length"):
        wrong("the mark is still there long after it was seen")
    shot(page, "13-mark-gone")
    page.context.close()
def drive_finger(browser: Browser) -> None:
    page = fresh(browser, "phone", finger=True)
    page.evaluate(
        """() => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name === 'The plan.md')
          const path = ws.bookmarks.forEntry({ path: note.path, is_dir: false }).path
          ws.bookmarks.toggle(ws.bookmarks.forHeading(path, 'Later'))
          ws.bookmarks.toggle(ws.bookmarks.forSearch('tea'))
          if (ws.panel !== 'tree') ws.showPanel('tree')
        }"""
    )
    page.wait_for_timeout(700)
    sizes = page.evaluate(ROWS)
    say(f"[phone] the rows: {json.dumps(sizes, ensure_ascii=False)}")
    shot(page, "20-phone")
    if len(sizes) != 2:
        wrong(f"[phone] the rows are not the two kept: {sizes}")
    for row in sizes:
        if row["tall"] < 44:
            wrong(f"a row is not a thumb tall: {row['label']!r} at {row['tall']}px")
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            say(f"--- old groups, {scheme} ---")
            drive_old_groups(browser, scheme)
        say("--- a block ---")
        drive_block(browser)
        say("--- a finger ---")
        drive_finger(browser)
    return DRIVE.verdict("groups kept from before give way to their bookmarks, and one can point at a block")
raise SystemExit(main())
