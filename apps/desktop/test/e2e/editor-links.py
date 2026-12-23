import json
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
CARD = ".orden-note-preview"
HERON = "---\ntags: [bird]\n---\n\n# Heron\n\nStill water.\n\n```ts\nconst a = 1\n```\n\n" + "A long day by the water.\n\n" * 30 + "## Later\n\nOnly this.\n"
REFUSING = """
() => {
  const put = IDBObjectStore.prototype.put
  window.refusing = { on: true, times: 0 }
  IDBObjectStore.prototype.put = function (row, ...rest) {
    const asked = put.call(this, row, ...rest)
    if (window.refusing.on && this.name === 'files' && row.path.endsWith('/Heron.md')) {
      window.refusing.times += 1
      asked.addEventListener('success', () => asked.transaction.abort())
    }
    return asked
  }
}
"""
NAMES = "window.ordenApp.workspace.notes.map((one) => one.name.replace(/\\.md$/, ''))"
def exists(page, name: str, there: bool = True) -> None:
    DRIVE.waited(page, f"{'' if there else '!'}{NAMES}.includes({json.dumps(name)})", f"{name} {'to be' if there else 'not to be'} a note", 10)
def says(note: Note, name: str, wanted: str, what: str) -> None:
    DRIVE.open_note(note.page, name)
    note.reads(wanted, what)
def hovered(page, at: int) -> None:
    page.mouse.move(4, 4)
    page.keyboard.down("Control")
    page.locator(".cm-content .orden-link").nth(at).hover()
    page.locator(f"{CARD} .cm-content").wait_for()
    page.keyboard.up("Control")
@DRIVE.part(**kit.DESK)
def hover(page) -> None:
    DRIVE.seed(page, HERON)
    note = Note(DRIVE, page, "See [[Heron]] and [[Heron#Later]].\n\nend§")
    def away() -> None:
        page.locator(".cm-line", has_text="end").first.click(position={"x": 6, "y": 8})
        page.wait_for_selector(CARD, state="detached")
    hovered(page, 0)
    check(page.locator(f"{CARD} .orden-note-preview-name").inner_text() == "Heron", "the card does not name its note")
    check("Still water." in page.locator(CARD).inner_text(), "the card does not show the note's words")
    page.locator(f"{CARD} .orden-code").first.wait_for()
    box = page.locator(CARD).bounding_box()
    check(box["y"] >= 0 and box["y"] + box["height"] <= 861, f"the card runs off the window: {box}")
    away()
    hovered(page, 1)
    line = page.locator(f"{CARD} .cm-line", has_text="Only this.")
    line.wait_for()
    page.evaluate(REFUSING)
    line.click()
    note.keys("End")
    note.type(" Typed in the card")
    wait_for(page, "window.refusing.times > 0", "the disk to refuse the words")
    note.type(", and more.")
    away()
    page.evaluate("() => { window.refusing.on = false }")
    kept = "async () => { const ws = window.ordenApp.workspace; return ((await ws.noteText(ws.notes.find((one) => one.name.startsWith('Heron')).path)) ?? '').includes('Only this. Typed in the card, and more.') }"
    wait_for(page, kept, "the words the disk refused to be written after all")
    hovered(page, 1)
    page.locator(f"{CARD} .cm-line", has_text="and more.").click()
    note.keys("Escape")
    page.wait_for_selector(CARD, state="detached")
@DRIVE.part(**kit.DESK)
def titles(page) -> None:
    DRIVE.seed(page, "# Plan\n\nplan words\n", "# Odd\n\nodd words\n", "# Shut\n\nshut words\n", "# Alpha\n\n[[Plan]] [[Shut]] [p](Plan.md)\n")
    note = Note(DRIVE, page)
    def titled(name: str, words: str) -> None:
        DRIVE.open_note(page, name)
        page.locator(".orden-note-head [data-title]", has_text=name).first.click()
        note.keys("End" + " Backspace" * len(name))
        note.type(words)
    titled("Plan", "Roadmap")
    note.keys("ArrowDown End")
    note.type(" and more")
    note.reads("plan words and more", "words typed after a new title")
    exists(page, "Roadmap")
    exists(page, "Plan", there=False)
    titled("Odd", "Q3: plan/review?")
    note.keys("ArrowDown End")
    note.type(" and more")
    note.reads("odd words and more", "words typed after a title no file can have")
    exists(page, "Odd")
    titled("Shut", "Closed now")
    note.keys("Control+w")
    exists(page, "Closed now")
    says(note, "Alpha", "[[Roadmap]] [[Closed now]] [p](Roadmap.md)", "the links to renamed notes")
    DRIVE.reading(page)
    title = page.locator("article#write .orden-note-head [data-title]")
    check(title.inner_text() == "Alpha" and title.get_attribute("contenteditable") is None, "the reading view does not show the title")
@DRIVE.part(**kit.DESK)
def carved(page) -> None:
    body = "## Intro\n\nsee [[#Later]], [[#^blk]] and [m](#later)\n\n## Later\n\nback to [[#Intro]]\n\npara ^blk"
    DRIVE.seed(page, f"# Beta\n\n{body}\n", "# Alpha\n\n[[Beta#Later]] and [[Beta#^blk]]\n")
    page.evaluate("() => window.ordenApp.links.scanned()")
    note = Note(DRIVE, page)
    at = body.index("## Later")
    for row, marked in (("Split at caret", f"{body[:at]}§{body[at:]}"), ("Extract selection", f"{body[:at]}§{body[at:]}§")):
        DRIVE.open_note(page, "Beta")
        note.write(marked)
        note.row(row)
        exists(page, "Later")
        DRIVE.open_note(page, "Beta")
        for link in ("[[Later#Later]]", "[[Later#^blk]]", "[m](Later.md#later)"):
            note.holds(link, f"{row}: a link that followed its place")
        DRIVE.open_note(page, "Later")
        for part in ("back to [[Beta#Intro]]", "para ^blk"):
            note.holds(part, f"{row}: the new note")
        says(note, "Alpha", "[[Later#Later]] and [[Later#^blk]]", f"{row}: another note's links")
        page.evaluate("() => window.ordenApp.workspace.undoFileAction()")
        exists(page, "Later", there=False)
        says(note, "Beta", body, f"{row} undone")
        says(note, "Alpha", "[[Beta#Later]] and [[Beta#^blk]]", f"{row} undone: another note's links")
@DRIVE.part(**kit.DESK)
def backlinks(page) -> None:
    DRIVE.seed(page, "# Heron\n\nwords\n", *(f"# Bird {at:03d}\n\nSee [[Heron]] {at}.\n" for at in range(300)))
    DRIVE.open_note(page, "Heron")
    page.evaluate("() => window.ordenApp.workspace.showPanel('links')")
    page.locator("aside .hit").nth(5).wait_for()
    page.locator("aside .hit").first.hover()
    page.mouse.wheel(0, 6000)
    page.set_viewport_size({"width": 1180, "height": 700})
    holes = """(() => {
      const row = [...document.querySelectorAll('aside .hit')].find((one) => one.getBoundingClientRect().top > 200)
      if (!row) return 99
      const { left, width } = row.getBoundingClientRect()
      let empty = 0
      for (let y = 200; y < innerHeight - 60; y += 6)
        if (!document.elementFromPoint(left + width / 2, y)?.closest('li[data-row]')) empty += 1
      return empty
    })()"""
    if not DRIVE.waited(page, f"{holes} <= 3", "the scrolled backlinks without holes", 5):
        DRIVE.say(f"{page.evaluate(holes)} empty strips")
@DRIVE.part(**kit.DESK)
def nested(page) -> None:
    DRIVE.seed(page, "# Launch\n\nthe plan\n", "# Timeline\n\nwhen\n")
    page.evaluate("() => { const ws = window.ordenApp.workspace; if (ws.panel !== 'tree') ws.showPanel('tree') }")
    move = """async ([from, into]) => {
      const ws = window.ordenApp.workspace
      const at = (name) => `${ws.activeSpace.root.replace(/\\/+$/, '')}/${name}`
      await ws.moveMany([at(from)], into ? at(into) : ws.activeSpace.root)
      if (into) ws.device.expand(at(into))
      await ws.loadTree()
    }"""
    page.evaluate(move, ["Timeline.md", "Launch"])
    holder = page.locator("aside .row[aria-expanded]", has_text="Launch")
    holder.wait_for()
    page.locator("aside .row", has_text="Timeline").wait_for()
    check(page.locator("aside .row", has_text="Launch").count() == 1, "a note that holds notes is listed twice")
    holder.click()
    wait_for(page, "window.orden?.state.doc.toString().includes('the plan')", "the note that holds notes to open")
    page.evaluate(move, ["Launch/Timeline.md", ""])
    page.wait_for_selector("aside .row[aria-expanded]", state="detached")
    check(page.locator("aside .row", has_text="Launch").count() == 1, "the note did not come back as a plain note")
raise SystemExit(DRIVE.play("a link shows, follows and keeps its note through renames, splits and a disk that refuses"))
