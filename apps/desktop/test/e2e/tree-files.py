import json
from collections.abc import Callable
from typing import Any
import kit
from harness import Drive
from tree_kit import SHEET, choose, drag, files, holds, menu, row, unfold, write

DRIVE = Drive(__file__)
WORK = {"Plan.md": "# Plan\n\nthe plan\n", "Work/Goal.md": "# Goal\n\nthe goal\n", "Work/Ideas.md": "# Ideas\n\nideas\n"}
START = ["Read me.md", *WORK]
MANY = {name: "words\n" for name in ("Alder.md", "Birch.md", "Cedar.md", "Work/Goal.md", "Work/Ideas.md")}
FRONT = "window.ordenApp.workspace.active?.path"
def but(*gone: str, also: tuple[str, ...] = ()) -> list[str]:
    return [one for one in START if one not in gone] + list(also)
def ground(page: Any, label: str) -> None:
    page.locator("aside [data-space-rest]").click(button="right", position={"x": 20, "y": 8})
    choose(page, label)
def named(page: Any, name: str) -> None:
    DRIVE.wait_for(page, "document.activeElement?.closest('aside .naming')", "the keyboard in the name field")
    page.keyboard.type(name)
    page.keyboard.press("Enter")
    page.locator("aside .naming").wait_for(state="detached")
def inside(page: Any, at: str, label: str, name: str) -> None:
    menu(page, at, "New note inside")
    page.locator(".side [role=menuitem]").filter(has_text=label).first.click()
    named(page, name)
def reads(page: Any, at: str, words: str) -> None:
    row(page, at).click()
    DRIVE.wait_for(
        page,
        f"{FRONT}?.endsWith({json.dumps('/' + at)}) && document.querySelector('.cm-content')?.textContent.includes({json.dumps(words)})",
        f"{at} with its words",
    )
def step(page: Any, act: Callable[[], object], want: list[str], what: str) -> None:
    page.evaluate("() => { window.stepWas = window.ordenApp.workspace.undone.last }")
    act()
    holds(DRIVE, page, want, what)
    DRIVE.wait_for(page, "window.ordenApp.workspace.undone.last !== window.stepWas", f"{what} as a step")
def there_and_back(page: Any, act: Callable[[], object], after: list[str], what: str) -> None:
    step(page, act, after, what)
    for chord, want in (("Control+z", START), ("Control+Shift+z", after), ("Control+z", START), ("Control+y", after), ("Control+z", START)):
        step(page, lambda chord=chord: page.keyboard.press(chord), want, f"{what}, then {chord}")
def question(page: Any, title: str) -> Any:
    sheet = page.locator(f'{SHEET}[aria-label="{title}"]')
    sheet.wait_for()
    DRIVE.wait_for(page, "document.activeElement?.type === 'submit'", f"the keyboard on the answer to {title}")
    return sheet
@DRIVE.part(**kit.DESK)
def made(page) -> None:
    write(page, {"Deep work.md": "# Deep work\n", "Reading/Chapter one.md": "reading\n"})
    ground(page, "New note")
    named(page, "From the ground")
    ground(page, "New canvas")
    named(page, "Ground plane")
    inside(page, "Reading", "New note", "Inside the folder")
    inside(page, "Deep work.md", "New note", "Inside the note")
    want = ["Deep work/Deep work.md", "Deep work/Inside the note.md", "From the ground.md", "Ground plane.canvas"]
    holds(DRIVE, page, [*want, "Read me.md", "Reading/Chapter one.md", "Reading/Inside the folder.md"], "four things made")
@DRIVE.part(**kit.DESK)
def undone(page) -> None:
    write(page, WORK, "Work")
    holds(DRIVE, page, START, "the start")
    there_and_back(page, lambda: menu(page, "Work/Goal.md", "Delete"), but("Work/Goal.md"), "a note deleted")
    def folder() -> None:
        menu(page, "Work", "Delete")
        question(page, "Delete Work with 2 files?")
        page.keyboard.press("Enter")
    there_and_back(page, folder, but("Work/Goal.md", "Work/Ideas.md"), "a folder deleted")
    def rename() -> None:
        menu(page, "Plan.md", "Rename")
        named(page, "Roadmap")
    there_and_back(page, rename, but("Plan.md", also=("Roadmap.md",)), "a note renamed")
    reads(page, "Plan.md", "the plan")
    def move() -> None:
        page.keyboard.press("Control+Shift+P")
        page.locator(".palette input").fill("Move this note")
        page.locator(".palette [role=option]").filter(has_text="Move this note").first.click()
        page.locator(f"{SHEET} input").first.fill("Work")
        page.locator(".found-row").filter(has_text="Work").first.click()
        page.locator(SHEET).wait_for(state="detached")
        row(page, "Read me.md").focus()
    there_and_back(page, move, but("Plan.md", also=("Work/Plan.md",)), "a note moved")
    def fresh() -> None:
        ground(page, "New note")
        named(page, "Fresh")
    there_and_back(page, fresh, but(also=("Fresh.md",)), "a note made")
    unfold(page, "Work")
    reads(page, "Work/Goal.md", "the goal")
    reads(page, "Work/Ideas.md", "ideas")
    reads(page, "Plan.md", "the plan")
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.type(" and more")
    page.keyboard.press("Control+z")
    DRIVE.wait_for(page, "!document.querySelector('.cm-content').textContent.includes('and more')", "typed words undone")
    holds(DRIVE, page, START, "the files after an undo in the note")
@DRIVE.part(**kit.DESK)
def many(page) -> None:
    write(page, MANY, "Work")
    start = files(page)
    left = [one for one in start if one not in ("Alder.md", "Birch.md")]
    def pick() -> None:
        row(page, "Alder.md").click()
        row(page, "Birch.md").click(modifiers=["Alt"])
        DRIVE.wait_for(page, "document.querySelectorAll('aside .row.is-picked').length === 2", "two rows picked")
    def back(what: str) -> None:
        row(page, "Cedar.md").focus()
        page.keyboard.press("Control+z")
        holds(DRIVE, page, start, what)
    def shut() -> None:
        page.locator(SHEET).wait_for(state="detached")
    pick()
    drag(page, row(page, "Alder.md"), row(page, "Work"))
    question(page, "Move 2 files from Notes to Work?")
    page.keyboard.press("Escape")
    shut()
    holds(DRIVE, page, start, "a move of two called off")
    pick()
    drag(page, row(page, "Alder.md"), row(page, "Work"))
    question(page, "Move 2 files from Notes to Work?")
    page.keyboard.press("Enter")
    holds(DRIVE, page, [*left, "Work/Alder.md", "Work/Birch.md"], "two moved")
    back("two moved, undone with one press")
    pick()
    row(page, "Birch.md").focus()
    page.keyboard.press("Delete")
    question(page, "Delete 2 files?").get_by_role("button", name="Cancel").click()
    shut()
    holds(DRIVE, page, start, "a delete of two called off")
    menu(page, "Alder.md", "Delete 2 items")
    question(page, "Delete 2 files?").locator("input[type=checkbox]").check()
    page.locator(f"{SHEET} button[type=submit]").click()
    holds(DRIVE, page, left, "two deleted")
    back("two deleted, undone with one press")
    pick()
    menu(page, "Alder.md", "Delete 2 items")
    holds(DRIVE, page, left, "two deleted, not asked again")
    back("two deleted unasked, undone")
    page.evaluate("() => window.ordenApp.settings.show('general')")
    asks = page.locator('[role=switch][aria-label="Ask before deleting"]')
    DRIVE.check(asks.get_attribute("aria-checked") == "false", "Settings shows deleting as asked about")
    asks.click()
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    pick()
    menu(page, "Alder.md", "Delete 2 items")
    question(page, "Delete 2 files?")
    page.keyboard.press("Escape")
    shut()
    menu(page, "Cedar.md", "Delete")
    holds(DRIVE, page, [one for one in start if one != "Cedar.md"], "one file deleted without a question")
@DRIVE.part(**kit.DESK)
def folders(page) -> None:
    write(page, {"Projects/Loft.md": "the loft\n", "Handbook/index.md": "the front page\n", "Handbook/One.md": "one\n"}, "Handbook")
    projects = row(page, "Projects")
    projects.locator(".twist").click()
    row(page, "Projects/Loft.md").wait_for()
    DRIVE.check(not str(page.evaluate(FRONT)).endswith("Projects.md"), "a press on the chevron opened the folder's page")
    projects.locator(".orden-row-label").click()
    DRIVE.wait_for(page, f"{FRONT}?.endsWith('Projects/Projects.md') && document.querySelector('.cm-content')", "the folder's page")
    DRIVE.check(row(page, "Projects/Loft.md").is_visible(), "a press on the name folded the folder")
    DRIVE.check("Projects/Projects.md" not in files(page), "looking at a folder wrote a note into it")
    page.locator(".cm-content").click()
    page.keyboard.type("The two of them")
    DRIVE.wait_for(page, "window.ordenApp.workspace.files.some((one) => one.path.endsWith('Projects/Projects.md'))", "the folder's note written")
    DRIVE.check(row(page, "Projects/Projects.md").count() == 0, "a folder's own note is a row inside itself")
    DRIVE.check(row(page, "Handbook/index.md").count() == 0, "a folder's index is a row inside itself")
    reads_index = f"{FRONT}?.endsWith('Handbook/index.md') && document.querySelector('.cm-content')?.textContent.includes('front page')"
    row(page, "Handbook").locator(".orden-row-label").click()
    DRIVE.wait_for(page, reads_index, "the folder's index")
@DRIVE.part(**kit.DESK)
def long(page) -> None:
    write(page, {f"note-{at:04d}.md": f"note {at}\n" for at in range(3000)})
    focused = "document.activeElement?.dataset.path?.endsWith('/{0}') && document.activeElement.getBoundingClientRect().bottom <= innerHeight"
    row(page, "note-0000.md").focus()
    for key, name in (("End", "Read me.md"), ("Home", "note-0000.md")):
        page.keyboard.press(key)
        DRIVE.wait_for(page, focused.format(name), f"{name} after {key}")
    page.keyboard.type("note-1987")
    DRIVE.wait_for(page, focused.format("note-1987.md"), "the note whose name was typed")
    page.keyboard.press("Enter")
    DRIVE.wait_for(page, f"{FRONT}?.endsWith('note-1987.md')", "the far note open")
    DRIVE.check(page.locator("aside .row[data-path]").count() < 300, "a list of 3,000 notes draws every row")
raise SystemExit(DRIVE.play("files are made, moved, renamed, deleted and brought back in the file list"))
