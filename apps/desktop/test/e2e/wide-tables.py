from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
LONG = "some longer words in every cell of the row"
WIDE = "| " + " | ".join(f"Column {n} with a few words in its head" for n in range(7)) + " |\n|" + "---|" * 7 + "\n" + ("| " + " | ".join(LONG for _ in range(7)) + " |\n") * 2
SOME = "| Ma | Mb | Mc |\n|---|---|---|\n" + "".join("| " + " | ".join(f"{row} few more words in every cell here" for _ in range(3)) + " |\n" for row in ["one", "two"])
NARROW = "| A | B |\n|---|---|\n| 1 | 2 |\n"
QUOTED = "".join(f"> {line}\n" for line in WIDE.splitlines())
LISTED = "".join(f"  {line}\n" for line in WIDE.splitlines())
CALLOUT = "> [!note] Callout\n" + QUOTED
NOTE = f"# Wide\n\nA line of words.\n\n{WIDE}\nBetween.\n\n{NARROW}\nMiddle.\n\n{SOME}\nQuoted.\n\n{QUOTED}\nCalled.\n\n{CALLOUT}\nListed.\n\n- item\n\n{LISTED}\nAfter.\n"
BOXES = """([column, scroll, pane]) => {
  const page = document.querySelector(column)
  const box = (one) => { const r = one.getBoundingClientRect(); return [r.left, r.right] }
  const style = getComputedStyle(page)
  const left = page.getBoundingClientRect().left + parseFloat(style.paddingLeft)
  const right = page.getBoundingClientRect().right - parseFloat(style.paddingRight)
  const host = page.closest(pane)
  const inner = host.getBoundingClientRect().left + host.clientLeft
  const names = ['wide', 'narrow', 'some', 'quoted', 'called', 'listed']
  const tables = Object.fromEntries([...page.querySelectorAll(scroll)].map((one, at) => {
    const table = one.querySelector('table')
    const parent = one.parentElement.closest('li, blockquote, .cm-line') ?? one.parentElement
    const style = getComputedStyle(parent)
    const start = parent.getBoundingClientRect().left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
    return [names[at], { scroll: box(one), table: box(table), start, top: [one, one.parentElement].some((part) => part.parentElement === page && part.matches(scroll + ', .orden-table-wrap')) }]
  }))
  return { column: [left, right], pane: [inner, inner + host.clientWidth], tables, spill: host.scrollWidth - host.clientWidth }
}"""
def check(label: str, ok: bool, got: object) -> None:
    if ok:
        say(f"[{label}] ok")
    else:
        wrong(f"[{label}] {got!r}")
def boxes(page: Page, editing: bool) -> dict:
    if editing:
        return page.evaluate(BOXES, [".cm-content", ".orden-table-scroll", ".cm-scroller"])
    return page.evaluate(BOXES, ["article.orden-write", ".reading-table", ".scroller"])
def narrow(where: str, got: dict, tail: float) -> None:
    left, right = got["column"]
    one = got["tables"]["narrow"]
    check(f"{where}: the narrow table starts with the text", abs(one["table"][0] - left) <= 0.5, got)
    if tail:
        check(f"{where}: the narrow table keeps its room past the text", abs(one["scroll"][1] - right - tail) <= 0.5, got)
        check(f"{where}: the narrow table keeps its width", abs(one["table"][1] - one["table"][0] - 0.6 * (right - left + tail)) <= 1, got)
    else:
        check(f"{where}: the narrow table stays in the column", one["table"][1] <= right + 0.5, got)
    check(f"{where}: nothing spills past the pane", got["spill"] == 0, got)
def wide(where: str, got: dict, room: float) -> None:
    left, right = got["column"]
    some, very = got["tables"]["some"], got["tables"]["wide"]
    check(f"{where}: a table wider than the text starts with the text", abs(some["table"][0] - left) <= 0.5, got)
    check(f"{where}: and grows to the right", right + 40 < some["table"][1] < got["pane"][1] - room - 200, got)
    gaps = (very["scroll"][0] - got["pane"][0], got["pane"][1] - very["scroll"][1])
    check(f"{where}: a very wide table leaves the same room on both sides", abs(gaps[0] - gaps[1]) <= 1, gaps)
    check(f"{where}: and reaches the room on both sides", abs(gaps[0] - room) <= 1, gaps)
    check(f"{where}: the very wide table is not cut", abs(very["table"][0] - very["scroll"][0]) <= 0.5 and very["table"][1] <= very["scroll"][1] + 0.5, got)
def nested(where: str, got: dict) -> None:
    inner = [one for one in got["tables"].values() if not one["top"]]
    check(f"{where}: the tables in quotes, callouts and lists are there", len(inner) == 3, got)
    for one in inner:
        check(f"{where}: a table in a quote, callout or list starts where its text starts", abs(one["scroll"][0] - one["start"]) <= 0.5, one)
def grows(page: Page) -> None:
    table = "[...document.querySelectorAll('.cm-content .orden-table-wrap')].find((w) => w.querySelector('th').textContent.startsWith('Ma'))"
    edge = lambda: page.evaluate(f"() => {{ const b = ({table}).querySelector('table').getBoundingClientRect(); return [b.left, b.right] }}")
    before = edge()
    cell = page.evaluate(f"() => {{ const b = [...({table}).querySelectorAll('tbody td')][2].getBoundingClientRect(); return [b.left + 6, b.top + b.height / 2] }}")
    page.mouse.click(cell[0], cell[1])
    page.keyboard.press("End")
    page.keyboard.type("i" * 50)
    DRIVE.settled(page)
    after = edge()
    check("typing in a table wider than the text keeps its left edge", abs(after[0] - before[0]) <= 0.5 and after[1] > before[1] + 100, [before, after])
    for _ in range(3):
        page.keyboard.press("Control+z")
    page.keyboard.press("Escape")
    DRIVE.settled(page)
    head = f"({table}).querySelector('th')"
    grip = page.evaluate(f"() => {{ const b = {head}.querySelector('.orden-table-resize').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] }}")
    first = page.evaluate(f"() => {head}.getBoundingClientRect().right")
    page.mouse.move(grip[0], grip[1])
    page.mouse.down()
    for step in range(1, 9):
        page.mouse.move(grip[0] + 10 * step, grip[1])
    DRIVE.settled(page)
    moved = page.evaluate(f"() => {head}.getBoundingClientRect().right") - first
    page.mouse.up()
    check("a column dragged 80px wider ends 80px further right", abs(moved - 80) <= 2, moved)
    page.keyboard.press("Control+z")
    page.keyboard.press("Escape")
    DRIVE.settled(page)
    last = page.evaluate(f"() => {{ const b = [...({table}).querySelectorAll('tbody td')].at(-1).getBoundingClientRect(); return [b.right - 10, b.top + b.height / 2] }}")
    page.mouse.move(last[0], last[1])
    DRIVE.settled(page)
    bar = page.evaluate(f"() => {{ const b = ({table}).querySelector('.orden-table-add-column').getBoundingClientRect(); return [b.left + b.width / 2, b.top + 20] }}")
    for step in range(1, 21):
        page.mouse.move(last[0] + (bar[0] - last[0]) * step / 20, last[1] + (bar[1] - last[1]) * step / 20)
    DRIVE.settled(page)
    reached = page.evaluate(f"() => ({table}).classList.contains('is-near')")
    check("the add-column bar stays on the way to it", reached, reached)
    page.mouse.move(5, 5)
def top(head: str) -> str:
    return f"[...document.querySelectorAll('#write > .orden-table-wrap')].find((w) => w.querySelector('th').textContent.startsWith('{head}'))"
def middle(page: Page, wrap: str, row: int, column: int) -> list[float]:
    return page.evaluate(f"() => {{ const b = [...({wrap}).querySelectorAll('tbody tr')][{row}].querySelectorAll('td')[{column}].getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] }}")
def drag(page: Page, start: list[float], end: list[float]) -> None:
    page.mouse.move(start[0], start[1])
    page.mouse.down()
    for step in range(1, 11):
        page.mouse.move(start[0] + (end[0] - start[0]) * step / 10, start[1] + (end[1] - start[1]) * step / 10)
    DRIVE.settled(page)
def picks(page: Page, head: str) -> None:
    wrap = top(head)
    drag(page, middle(page, wrap, 0, 0), middle(page, wrap, 1, 2))
    got = page.evaluate(f"""() => {{ const w = {wrap}; const box = w.querySelector('.orden-table-pick'); const r = box.getBoundingClientRect()
      const a = [...w.querySelectorAll('tbody tr')][0].querySelectorAll('td')[0].getBoundingClientRect()
      const b = [...w.querySelectorAll('tbody tr')][1].querySelectorAll('td')[2].getBoundingClientRect()
      return {{ shown: box.classList.contains('is-shown'), picked: w.querySelectorAll('.is-picked').length, edges: [r.left - a.left, r.right - b.right, r.top - a.top, r.bottom - b.bottom] }} }}""")
    page.mouse.up()
    page.keyboard.press("Escape")
    DRIVE.settled(page)
    check(f"dragging over six cells of the {head} table picks all six", got["picked"] == 6, got)
    check(f"and the {head} table's pick box hugs them", got["shown"] and all(abs(one) <= 2 for one in got["edges"]), got)
def moves(page: Page) -> None:
    wrap = top("M")
    order =lambda: page.evaluate(f"() => [[...({wrap}).querySelectorAll('th')].map((one) => one.textContent.trim()), [...({wrap}).querySelectorAll('tbody tr')].map((one) => one.querySelector('td').textContent.trim().split(' ')[0])]")
    for axis, handle, cell, aim in [
        ("row", ".orden-table-grip-row", (0, 1), lambda b: [b[0], b[1] + b[3] * 0.4]),
        ("column", ".orden-table-grip-column", (0, 0), lambda b: [b[0] + b[2] * 0.4, b[1]]),
    ]:
        at = middle(page, wrap, *cell)
        page.mouse.move(at[0], at[1])
        DRIVE.settled(page)
        grip = page.evaluate(f"() => {{ const b = ({wrap}).querySelector('{handle}').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2] }}")
        last = page.evaluate(f"() => {{ const b = (('{axis}' === 'row' ? [...({wrap}).querySelectorAll('tbody tr')][1] : ({wrap}).querySelectorAll('th')[1])).getBoundingClientRect(); return [b.right, b.bottom, b.width, b.height] }}")
        end = aim(last)
        drag(page, grip, [end[0] if axis == "column" else grip[0], end[1] if axis == "row" else grip[1]])
        page.mouse.up()
        DRIVE.settled(page)
        got = order()
        want = [["Ma", "Mb", "Mc"], ["two", "one"]] if axis == "row" else [["Mb", "Ma", "Mc"], ["one", "two"]]
        check(f"a {axis} dragged one place along lands there", got == want, got)
        page.keyboard.press("Control+z")
        page.keyboard.press("Escape")
        DRIVE.settled(page)
    check("and undoing puts it back", order() == [["Ma", "Mb", "Mc"], ["one", "two"]], order())
INSIDE = """() => [...document.querySelectorAll('.cm-content .cm-line .orden-table-scroll')].map((one) => {
  const line = one.closest('.cm-line'); const style = getComputedStyle(line); const b = line.getBoundingClientRect(); const s = one.getBoundingClientRect()
  return [s.left - b.left - parseFloat(style.paddingLeft) - parseFloat(style.borderLeftWidth), s.right - b.right + parseFloat(style.paddingRight) + parseFloat(style.borderRightWidth)] })"""
def boxed(page: Page) -> None:
    page.evaluate("() => document.querySelector('.cm-scroller').scrollTo(0, 1e6)")
    page.wait_for_function("() => document.querySelectorAll('.cm-content .cm-line .orden-table-scroll').length >= 2")
    DRIVE.settled(page)
    got = page.evaluate(INSIDE)
    check("the editor draws the tables in a quote and a callout", len(got) >= 2, got)
    check("a table in a quote or callout keeps to the quote's text", all(abs(left) <= 0.5 and abs(right) <= 0.5 for left, right in got), got)
    page.evaluate("() => document.querySelector('.cm-scroller').scrollTo(0, 0)")
    DRIVE.settled(page)
def unfocused(page: Page) -> None:
    got = page.evaluate("""() => { const c = document.querySelector('.cm-content')
      const boxes = () => [...c.querySelectorAll(':scope > .orden-table-wrap table')].map((t) => { const b = t.getBoundingClientRect(); return [b.left, b.right] })
      const focused = boxes(); c.removeAttribute('id'); const unfocused = boxes(); c.id = 'write'
      return { focused, unfocused, page: c.classList.contains('orden-write') } }""")
    same = len(got["focused"]) >= 3 and all(abs(a - b) <= 0.5 for one, two in zip(got["focused"], got["unfocused"]) for a, b in zip(one, two))
    check("a pane without the focus draws its tables as the focused one does", got["page"] and same, got)
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1800, "height": 1000})
    DRIVE.open(page)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Wide")
    page.wait_for_selector(".orden-table-resize")
    DRIVE.settled(page)
    gutter = page.evaluate("() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-5'))")
    got = boxes(page, True)
    narrow("editor", got, gutter)
    wide("editor", got, 2 * gutter)
    shot(page, "editor")
    for width in [1300, 1000, 760, 420, 360]:
        page.set_viewport_size({"width": width, "height": 1000})
        DRIVE.settled(page)
        narrow(f"editor at {width}", boxes(page, True), gutter)
    page.set_viewport_size({"width": 1800, "height": 1000})
    DRIVE.settled(page)
    grows(page)
    picks(page, "Ma")
    picks(page, "Column 0")
    moves(page)
    unfocused(page)
    boxed(page)
    DRIVE.reading(page)
    page.wait_for_selector(".reading-table")
    DRIVE.settled(page)
    got = boxes(page, False)
    narrow("reading", got, 0)
    wide("reading", got, gutter)
    nested("reading", got)
    shot(page, "reading")
    page.evaluate("() => [...document.querySelectorAll('blockquote')].at(-1).scrollIntoView()")
    shot(page, "reading-quoted")
    for width in [1300, 1000, 760, 420, 360]:
        page.set_viewport_size({"width": width, "height": 1000})
        DRIVE.settled(page)
        got = boxes(page, False)
        narrow(f"reading at {width}", got, 0)
        nested(f"reading at {width}", got)
    page.close()
    phone = DRIVE.page(browser, viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
    DRIVE.open(phone)
    DRIVE.seed(phone, NOTE)
    DRIVE.open_note(phone, "Wide")
    phone.wait_for_selector(".orden-table-wrap")
    DRIVE.settled(phone)
    got = boxes(phone, True)
    check("on a phone the note never scrolls sideways", got["spill"] == 0, got["spill"])
    check("on a phone the narrow table starts with the text", abs(got["tables"]["narrow"]["table"][0] - got["column"][0]) <= 0.5, got)
    shot(phone, "phone")
raise SystemExit(DRIVE.run(drive, "a wide table grows to the right of the text first, then to the left, and nothing else moves"))
