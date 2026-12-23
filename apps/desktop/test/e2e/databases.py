import json

import kit
from editor_kit import Note
from harness import Drive, experimental_on

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
BASE = """filters: 'file.inFolder("Projects")'
formulas:
  Tasks: 'file.backlinks.filter(list(value.asFile().properties.project).contains(file))'
  Tasks_count: list(formula.Tasks).length
orden:
  properties:
    status:
      options:
        - { value: To do, tone: '1' }
        - { value: Doing, tone: '5' }
        - { value: Done, tone: '4' }
  buttons:
    Done:
      set: { status: Done }
  automations:
    - when: { property: status, is: Done }
      set: { finished: "{{date}}" }
views:
  - type: table
    name: All
    order: [file.name, note.status, formula.Tasks_count, button.Done]
    orden:
      colour: 'if(status == "Done", "4", null)'
  - type: form
    name: New
    order: [file.name, note.status]
"""
FILES = {
    "Projects/Thesis.md": "---\nstatus: Doing\n---\n# Thesis\n",
    "Projects/Garden.md": "---\nstatus: To do\n---\n# Garden\n",
    "Tasks/Intro.md": '---\nproject: "[[Thesis]]"\n---\n# Intro\n',
    "Tasks/Data.md": '---\nproject: "[[Thesis]]"\n---\n# Data\n',
    "Tasks/Beds.md": '---\nproject: "[[Garden]]"\n---\n# Beds\n',
    "Projects.base": BASE,
    "Library.md": "# Library\n\n![[Projects.base]]\n\nAfter the base.\n",
}
WRITE = """async (files) => {
  const ws = window.ordenApp.workspace
  const views = await window.ordenApp.tasks()
  for (const [path, text] of files) await views.writeFile(`${ws.activeSpace.root.replace(/\\/+$/, '')}/${path}`, text)
  await ws.loadTree()
}"""
OPEN = """async (view) => {
  const root = window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')
  return !!(await window.ordenApp.tasks()).openBaseFile(`${root}/Projects.base`, {}, view)
}"""
SAYS = """async ([path, part]) => {
  const ws = window.ordenApp.workspace
  return ((await ws.noteText(`${ws.activeSpace.root.replace(/\\/+$/, '')}/${path}`)) ?? '').includes(part)
}"""
WIDTH = "document.querySelector('.view-tab .heads .head:nth-child(2)').getBoundingClientRect().width"
SWITCH = '[role=switch][aria-label="Databases"]'


def says(page, path: str, part: str, there: bool = True) -> None:
    script = f"async () => (await ({SAYS})({json.dumps([path, part])})) === {json.dumps(there)}"
    DRIVE.waited(page, script, f"{path} {'to say' if there else 'to lose'} {part!r}", 10)


def switch(page, on: bool) -> None:
    experimental_on(page)
    page.locator(SWITCH).click()
    page.locator(f'{SWITCH}[aria-checked="{str(on).lower()}"]').wait_for()
    page.keyboard.press("Escape")


def row(page, words: str):
    return page.locator(".view-tab .line", has_text=words).first


def popover(page) -> None:
    front = page.locator(".pop[role=dialog]:not([inert])")
    front.wait_for()
    box = front.bounding_box()
    size = page.viewport_size
    fits = box["x"] >= 0 and box["y"] >= 0 and box["x"] + box["width"] <= size["width"] and box["y"] + box["height"] <= size["height"]
    check(fits, f"a popover at {box} leaves a window of {size}")
    page.keyboard.press("Escape")
    page.wait_for_selector(".pop[role=dialog]", state="detached")


def more(page, label: str) -> None:
    page.locator(".view-tab .head [aria-label=Settings]").first.click()
    page.locator(".pop[role=dialog] .settings .orden-row", has_text=label).first.click()


def seeded(page) -> None:
    wait_for(page, "typeof window.ordenApp.tasks === 'function'", "the app's views")
    page.evaluate(WRITE, list(FILES.items()))


@DRIVE.part(**kit.DESK)
def table(page) -> None:
    seeded(page)
    switch(page, True)
    page.evaluate(OPEN, "All")
    for name, count in (("Thesis", "2"), ("Garden", "1")):
        DRIVE.waited(page, f"[...document.querySelectorAll('.view-tab .line')].find((one) => one.textContent.includes('{name}'))?.querySelectorAll('.cell')[2]?.textContent.trim() === '{count}'", f"{count} tasks counted for {name}", 10)
    was = page.evaluate(WIDTH)
    grip = page.locator(".view-tab .heads .head:nth-child(2) .grip").first.bounding_box()
    x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 90, y, steps=6)
    check(page.evaluate(WIDTH) > was + 60, "dragging a column's edge does not widen it")
    page.evaluate("() => window.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))")
    page.mouse.move(x + 200, y, steps=6)
    page.mouse.up()
    DRIVE.settled(page)
    check(abs(page.evaluate(WIDTH) - was) < 1, "a cancelled drag of a column's edge was kept")
    heads = page.locator(".view-tab .heads .head")
    moving, beside = heads.nth(1).inner_text(), heads.nth(2).bounding_box()
    heads.nth(1).hover()
    page.mouse.down()
    page.mouse.move(beside["x"] + beside["width"] * 0.8, beside["y"] + 8, steps=6)
    page.locator(".view-tab .heads .head.is-after").wait_for()
    page.mouse.up()
    page.locator(".view-tab .heads .head:nth-child(3)", has_text=moving).wait_for()
    row(page, "Thesis").locator(".press").click()
    says(page, "Projects/Thesis.md", "status: Done")
    says(page, "Projects/Thesis.md", "finished:")
    page.locator(".view-tab .line.toned", has_text="Thesis").wait_for()
    row(page, "Garden").locator(".cell").first.click()
    page.keyboard.press("Control+z")
    says(page, "Projects/Thesis.md", "status: Doing")
    says(page, "Projects/Thesis.md", "finished:", there=False)
    page.locator(".view-tab .heads .head", has_text="status").first.click(button="right")
    page.locator(".menu [role=menuitem]", has_text="Options").first.click()
    wait_for(page, "document.querySelectorAll('.pop[role=dialog] .tone').length === 3", "the three choices of a status")
    popover(page)
    for label in ("Automations", "Colour"):
        more(page, label)
        popover(page)
    more(page, "Lock view")
    lock = page.locator(".view-tab button.lock")
    lock.wait_for()
    page.locator(".view-tab .heads .head", has_text="status").locator(".name").first.click()
    page.locator(".view-tab button.lock.shake").wait_for()
    check(not page.locator(".view-tab .head .arrow").count(), "a locked view was sorted")
    lock.click()
    lock.wait_for(state="detached")
    page.set_viewport_size({"width": 700, "height": 560})
    opens = page.locator(".view-tab .head [data-opens-popover]")
    check(opens.count() >= 3, f"a narrow window has {opens.count()} of filter, sort and settings")
    for at in range(opens.count()):
        opens.nth(at).click()
        popover(page)


@DRIVE.part(**kit.DESK)
def form(page) -> None:
    seeded(page)
    switch(page, True)
    page.evaluate(OPEN, "New")
    title = page.locator(".view-tab form.form .title")
    title.fill("Orchard")
    page.locator(".view-tab form.form .field").first.locator("button").click()
    page.locator("[role=listbox] [role=option]", has_text="Doing").first.click()
    page.wait_for_selector("[role=listbox]", state="detached")
    page.locator(".view-tab form.form button[type=submit]").click()
    says(page, "Projects/Orchard.md", "status: Doing")
    DRIVE.waited(page, "document.querySelector('.view-tab form.form .title')?.value === ''", "the form to empty itself", 5)


@DRIVE.part(**kit.DESK)
def off(page) -> None:
    seeded(page)
    note = Note(DRIVE, page)

    def hidden(when: str) -> None:
        listed = "window.ordenApp.workspace.files.some((one) => one.path.endsWith('/Projects.base'))"
        DRIVE.waited(page, listed, f"{when}: the base in the list of files", 10)
        check(not page.evaluate(OPEN, "All"), f"{when}: a base opens while databases are off")
        DRIVE.open_note(page, "Library")
        page.locator(".cm-line", has_text="After the base.").wait_for()
        check(not page.locator(".base-block").count(), f"{when}: a base is drawn in a note while databases are off")
        note.keys("Control+Shift+P")
        page.wait_for_selector(".palette input")
        note.type("new")
        page.locator(".palette [role=option]", has_text="New note").first.wait_for()
        check(not page.locator(".palette [role=option]", has_text="New database").count(), f"{when}: New database is offered while databases are off")
        note.keys("Escape")
        page.wait_for_selector(".palette input", state="detached")

    hidden("at first")
    switch(page, True)
    DRIVE.open_note(page, "Library")
    page.locator(".base-block", has_text="Thesis").wait_for()
    check(page.evaluate(OPEN, "All"), "a base does not open once databases are on")
    row(page, "Thesis").wait_for()
    switch(page, False)
    page.wait_for_selector(".view-tab", state="detached")
    hidden("turned off again")
    kept = page.evaluate("() => { const ws = window.ordenApp.workspace; return ws.noteText(`${ws.activeSpace.root.replace(/\\/+$/, '')}/Projects.base`) }")
    check(kept == BASE, "turning databases off and on changed the base's file")


raise SystemExit(DRIVE.play("a base counts, sets, colours and makes notes, and stays out of sight until it is turned on"))
