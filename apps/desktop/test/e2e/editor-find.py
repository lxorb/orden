import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check = DRIVE.check
WIND = "the wind came, and the Wind\ndropped again. a windmill\nturned once. wind, Wind, windward."
SEEN = """(() => {
  const hit = document.querySelector('.cm-searchMatch-selected')?.getBoundingClientRect()
  return !!hit && hit.bottom <= visualViewport.height && hit.top >= document.querySelector('.findbar').getBoundingClientRect().bottom
})()"""
MARKS = "document.querySelectorAll('.cm-searchMatch').length"
def tally(page, wanted: str, what: str) -> None:
    said = "document.querySelector('.findbar .tally')?.textContent.trim()"
    if not DRIVE.waited(page, f"{said} === '{wanted}'", f"{what} to count {wanted}", 8):
        DRIVE.say(f"the bar says {page.evaluate(said)!r}")
def flag(page, name: str) -> None:
    page.locator(f'.findbar .flag[aria-label="{name}"]').click()
@DRIVE.part(**kit.DESK)
def desk(page) -> None:
    note = Note(DRIVE, page, WIND.replace("wind came", "§wind§ came"))
    note.keys("Control+f")
    field = page.locator(".findbar input").first
    field.wait_for()
    check(field.input_value() == "wind", f"the bar opens on {field.input_value()!r}, not on the picked word")
    tally(page, "1 of 6", "the picked word")
    flag(page, "Match case")
    tally(page, "1 of 4", "Match case")
    flag(page, "Match case")
    flag(page, "Whole word")
    tally(page, "1 of 4", "Whole word")
    flag(page, "Whole word")
    flag(page, "Regular expression")
    field.fill("w[a-z]+mill")
    tally(page, "1 of 1", "a regular expression")
    flag(page, "Regular expression")
    field.fill("wind")
    tally(page, "1 of 6", "the word again")
    field.press("Enter")
    tally(page, "2 of 6", "Enter")
    field.press("Shift+Enter")
    tally(page, "1 of 6", "Shift+Enter")
    page.evaluate("() => window.orden.focus()")
    note.keys("Control+f")
    check(field.evaluate("(at) => at === document.activeElement"), "Ctrl+F in the note leaves an open bar without the keys")
    page.locator('.findbar .act[aria-label="Replace"]').click()
    page.locator(".findbar input").nth(1).fill("gale")
    page.locator(".findbar .apply").first.click()
    note.reads(WIND.replace("wind", "gale", 1), "Replace")
    page.locator(".findbar .apply").nth(1).click()
    note.reads(WIND.replace("wind", "gale").replace("Wind", "gale"), "Replace all")
    field.press("Escape")
    page.wait_for_selector(".findbar", state="detached")
    check(page.evaluate("() => window.orden.hasFocus"), "Escape does not give the caret back to the note")
    DRIVE.waited(page, f"{MARKS} === 0", "the marks to go with the bar", 5)
    note.write("wind and §wind§ and more wind.")
    note.keys("Control+f")
    tally(page, "2 of 3", "the second word picked")
    field.press("Alt+Enter")
    page.wait_for_selector(".findbar", state="detached")
    check(page.evaluate("() => window.orden.state.selection.ranges.length") == 3, "Alt+Enter does not pick every match")
    note.type("gust")
    note.reads("gust and gust and more gust.", "typing over every match")
@DRIVE.part(**kit.DESK)
def leaving(page) -> None:
    DRIVE.seed(page, "# Elsewhere\n\nNothing here.\n")
    note = Note(DRIVE, page, "a gale§")
    note.keys("Control+f")
    page.locator(".findbar input").first.fill("gale")
    page.wait_for_selector(".cm-searchMatch")
    DRIVE.open_note(page, "Elsewhere")
    page.wait_for_selector(".findbar", state="detached")
    DRIVE.open_note(page, "Page")
    page.locator(".cm-content", has_text="gale").first.wait_for()
    check(not page.locator(".findbar").count() and not page.evaluate(MARKS), "the bar or its marks came back with the tab")
    DRIVE.reading(page)
    page.locator("article#write").click()
    page.keyboard.press("Control+f")
    page.locator(".findbar input").first.fill("gale")
    tally(page, "1 of 1", "the reading view")
    check(not page.locator(".findbar .flag").count(), "a note being read offers flags it cannot honour")
    check(not page.locator('.findbar .act[aria-label="Replace"]').count(), "a note being read offers to replace")
@DRIVE.part(**kit.PHONE)
def finger(page) -> None:
    note = Note(DRIVE, page, WIND + "§")
    note.keys("Control+f")
    page.locator(".findbar input").first.fill("wind")
    page.wait_for_selector(".cm-searchMatch")
    for one in page.locator(".findbar .act:visible, .findbar .flag:visible").all():
        box = one.bounding_box()
        check(box["height"] >= 40, f"{one.get_attribute('aria-label')} is {box['height']}px high, too small for a finger")
    note.write("§" + WIND + "\n\nstill" * 40 + "\n\nthe last wind")
    page.locator(".findbar input").first.press("Shift+Enter")
    tally(page, "7 of 7", "a step back from the start")
    page.evaluate(kit.KEYBOARD, 320)
    DRIVE.waited(page, SEEN, "the found word to stay above the keyboard")
raise SystemExit(DRIVE.play("the find bar finds, counts, steps, replaces and goes"))
