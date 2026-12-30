import json
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
FORMS = [
    "![](https://youtu.be/dQw4w9WgXcQ)",
    "[[Plan]] and [[Plan\\|the plan]]",
    "[w](Plan.md)",
    "![[Plan]]",
    "#work/now",
    "words[^1]",
    "a %%hidden%% b <!-- gone --> c",
    "<u>under</u> <kbd>Ctrl</kbd> a<br>b",
    "==kept== ~~gone~~ `code` H~2~O $x^2$",
    "[web](https://example.com) [ref] HTML",
    '<b onclick="window.hurt = 1">b</b><img src="none.png" onerror="window.hurt = 1">',
    "<script>window.hurt = 1</script>",
]
HANDLER = len(FORMS) - 2
CELLS = "| Drawn | Words |\n| --- | --- |\n" + "".join(f"| {one} | row {at} |\n" for at, one in enumerate(FORMS))
CELLS += "\n[^1]: Said below.\n\n[ref]: https://ref.example\n\n*[HTML]: Markup\n\nend§"
PICTURES = ["![[name.png]]", "![[sized.png\\|80]]", "![[said.png\\|a hill\\|100]]", "![](../Pics/path.png)", "![](50%25%20x.png)", "before ![](sun%20🌞.png) after"]
FILES = ["name.png", "sized.png", "said.png", "path.png", "50% x.png", "sun 🌞.png"]
SMALL = "| Ma | Mb | Mc |\n| --- | --- | --- |\n| one | b | c |\n| two | e | f |\n| three | h | i |"
WIDE = "| " + " | ".join(f"Column {at} with a few words" for at in range(7)) + " |\n|" + " --- |" * 7 + "\n| " + " | ".join(["some longer words in a cell"] * 7) + " |"
SAID = "[...document.querySelectorAll('td')].filter((one) => one.getClientRects().length).map((one) => one.innerText.trim())"
FIRST = "[...document.querySelectorAll('.cm-content tbody tr')].map((one) => one.querySelector('td').textContent.trim()).join()"
HEADS = "[...document.querySelectorAll('.cm-content th')].map((one) => one.textContent.trim()).join()"
def cell(page, row: int, column: int = 0):
    return page.locator(".cm-content tbody tr").nth(row).locator("td").nth(column)
def middle(of) -> tuple[float, float]:
    box = of.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
@DRIVE.part(viewport={"width": 1180, "height": 1300})
def drawn_and_pressed(page) -> None:
    DRIVE.seed(page, "# Plan\n\nPlan words.\n")
    note = Note(DRIVE, page, CELLS)
    cell(page, 1).locator("a").first.wait_for()
    cell(page, 8).locator(".katex").wait_for()
    edited = page.evaluate(SAID)
    DRIVE.reading(page)
    page.locator(".reading-table .katex").first.wait_for()
    read = page.evaluate(SAID)
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    for at, (one, other) in enumerate(zip(edited, read)):
        check(one == other or at // 2 == HANDLER, f"a cell says {one!r} in the editor and {other!r} when read")
    check(len(edited) == len(read) == 2 * len(FORMS), f"{len(edited)} cells in the editor, {len(read)} when read")
    check(not page.evaluate("() => window.hurt"), "markup in a cell ran as the app")
    before = note.read()
    links = cell(page, 1)
    links.locator("a").first.click()
    check(links.inner_text() == FORMS[1], f"a pressed link shows {links.inner_text()!r}, not its source")
    note.keys("Escape")
    links.locator("a").first.click(button="right")
    menu = page.locator("[role=menu]").first
    menu.wait_for()
    for wanted in ("Open in new tab", "Copy link", "Edit link", "Remove link", "Paste"):
        check(wanted in menu.inner_text(), f"the menu of a link in a cell has no {wanted}")
    note.keys("Escape")
    cell(page, 5).locator("a").first.click()
    DRIVE.waited(page, "document.activeElement?.classList.contains('cm-content')", "a footnote in a cell to lead below", 5)
    page.route("**/*youtube*/**", lambda route: route.fulfill(body="<p>video", content_type="text/html"))
    check(not page.locator(".cm-content iframe").count(), "a video in a cell loads before it is pressed")
    cell(page, 0).locator(".embed-web").click()
    page.wait_for_selector(".cm-content td iframe", state="attached")
    note.reads(before, "pressing what cells draw changes nothing")
    links.locator("a").first.click(modifiers=["Control"])
    wait_for(page, "window.ordenApp.workspace.tabs.some((one) => one.path?.endsWith('/Plan.md'))", "the linked note")
@DRIVE.part(**kit.DESK)
def written(page) -> None:
    text = "Top\n\n| Name | Note |\n| --- | --- |\n| a | §bold |\n\nEnd words"
    note = Note(DRIVE, page, text)
    def inside() -> None:
        page.locator(".cm-line", has_text="End words").click()
        cell(page, 0, 1).click()
        note.keys("Control+a")
    for command in ("Heading 1", "Quote", "Bulleted list"):
        inside()
        note.keys("Control+Shift+P")
        page.wait_for_selector(".palette input")
        note.type(command)
        row = page.locator(".palette [role=option]", has_text=command).first
        row.wait_for()
        note.keys("Enter Escape") if row.get_attribute("aria-disabled") == "true" else row.click()
        page.wait_for_selector(".palette input", state="detached")
    note.reads(text.replace("§", ""), "commands with no place in a cell change nothing")
    inside()
    note.row("Link")
    note.holds("| a | [bold]() |", "Link in a cell")
    note.type("Plan.md")
    DRIVE.waited(page, r"/\| \[bold\]\(Plan\.md\) +\|/.test(window.orden.state.doc.toString())", "the caret to go on in the cell", 5)
    note.paste(files=[("a.png", "image/png", kit.png(4, 4))])
    DRIVE.waited(page, r"/\| a +\| \[bold\]\(Plan\.md!\[\]\([^)]+\)\) +\|\n\nEnd words\n?$/.test(window.orden.state.doc.toString())", "a picture pasted in the cell", 8)
    cell(page, 0, 1).click()
    page.locator(".cm-line", has_text="End words").click()
    note.row("Heading 1")
    note.holds("\n\n# End words", "a heading asked for in the note after a cell")
    cell(page, 0).click()
    note.keys("End")
    hands = page.context.new_cdp_session(page)
    hands.send("Input.imeSetComposition", {"text": "zhong", "selectionStart": 5, "selectionEnd": 5})
    note.paste(files=[("b.png", "image/png", kit.png(5, 5))])
    wait_for(page, "window.ordenApp.workspace.active.note.live.waiting.length === 1", "the picture to wait for the word being composed")
    hands.send("Input.insertText", {"text": "中文"})
    both = r"/\n\| a(中文)?!\[\]\([^)]+\)(中文)? +\|/.test(window.orden.state.doc.toString()) && window.orden.state.doc.toString().includes('中文')"
    DRIVE.waited(page, both, "a picture stored while a word was composed in a cell", 8)
@DRIVE.part(**kit.DESK)
def reshaped(page) -> None:
    note = Note(DRIVE, page, f"{SMALL}\n\nend§")
    def order(rows: str, heads: str, after: str) -> None:
        if not DRIVE.waited(page, f"{FIRST} === '{rows}' && {HEADS} === '{heads}'", f"{rows} under {heads} after {after}", 5):
            DRIVE.say(f"the table is {page.evaluate(FIRST)} under {page.evaluate(HEADS)}")
    cell(page, 0).click()
    note.keys("End")
    note.type(" new")
    note.keys("Alt+ArrowDown")
    order("two,one new,three", "Ma,Mb,Mc", "typing and Alt+Down")
    note.keys("Escape")
    for name, grip, at, onto in (
        ("row", ".orden-table-grip-row", (0, 1), lambda: middle(cell(page, 2))),
        ("column", ".orden-table-grip-column", (0, 0), lambda: middle(page.locator(".cm-content th").nth(1))),
    ):
        cell(page, *at).hover()
        start, end = middle(page.locator(f".cm-content {grip}")), onto()
        note.drag(start, (start[0], end[1] + 6) if name == "row" else (end[0] + 12, start[1]))
        order(*(("one new,three,two", "Ma,Mb,Mc") if name == "row" else ("b,h,e", "Mb,Ma,Mc")), f"dragging a {name}")
    page.locator(".cm-content table").hover()
    page.locator(".orden-table-add-row").click()
    page.locator(".cm-content table").hover()
    page.locator(".orden-table-add-column").click()
    DRIVE.waited(page, "document.querySelectorAll('.cm-content th').length === 4 && document.querySelectorAll('.cm-content tbody tr').length === 4", "a row and a column added", 5)
    for _ in range(30):
        if page.evaluate(FIRST) == "one,two,three":
            break
        note.keys("Control+z")
        DRIVE.settled(page)
    note.keys("Escape")
    order("one,two,three", "Ma,Mb,Mc", "undoing it all")
    note.drag(middle(cell(page, 0)), middle(cell(page, 1, 2)))
    DRIVE.waited(page, "document.querySelectorAll('.cm-content .is-picked').length === 6", "six picked cells", 5)
    note.keys("Delete")
    DRIVE.waited(page, r"/\| +\| +\| +\|\n\| +\| +\| +\|\n\| three +\| h +\| i +\|/.test(window.orden.state.doc.toString())", "six picked cells to be cleared", 5)
    note.write(f"{SMALL}\n\nend§")
    head = page.locator(".cm-content th").first
    was, grip = head.bounding_box()["width"], middle(head.locator(".orden-table-resize"))
    note.drag(grip, (grip[0] + 80, grip[1]))
    check(abs(head.bounding_box()["width"] - was - 80) < 4, f"a column pulled 80px wider went from {was} to {head.bounding_box()['width']}")
@DRIVE.part(**kit.DESK)
def dashes(page) -> None:
    text = "Either `a|b`\n| Ma | Mb |\n| --- | --- |\n| - | - |\n| one | two |\n| --- | :-: |\n\nend"
    note = Note(DRIVE, page, f"{text}§")
    rows = "window.orden.state.doc.toString().split('\\n').filter((one, at) => at !== 2 && one.startsWith('|')).map((one) => one.split('|').slice(1, -1).map((said) => said.trim()).join()).join('/')"
    def holds(wanted: str, after: str) -> None:
        if not DRIVE.waited(page, f"{rows} === 'Ma,Mb/{wanted}'", f"{wanted} after {after}", 5):
            DRIVE.say(f"the note is {note.read()!r}")
    def column(label: str) -> None:
        cell(page, 1).hover()
        page.locator(".cm-content .orden-table-grip-column").click()
        page.wait_for_selector("[role=menu] [role=menuitem]")
        note.menu(label)
    cell(page, 1).click()
    note.keys("End")
    note.type(" more")
    holds("-,-/one more,two/---,:-:", "typing beside a row of dashes")
    note.keys("Tab")
    note.type("new")
    note.keys("Enter Enter")
    note.type("last")
    holds("-,-/one more,new/---,:-:/,last", "Tab and Enter past a row of dashes")
    column("Sort descending")
    holds("one more,new/---,:-:/-,-/,last", "sorting rows of dashes")
    column("Align centre")
    DRIVE.waited(page, "/^\\| :-+: +\\| -+ +\\|$/.test(window.orden.state.doc.line(3).text)", "the line under the heading alone to take the alignment", 5)
    cell(page, 1).click()
    note.keys("Alt+ArrowUp")
    holds("---,:-:/one more,new/-,-/,last", "moving a row of dashes under the heading")
    cell(page, 2).click()
    note.paste("p\tq\nr\ts")
    holds("---,:-:/one more,new/p,q/r,s", "pasting cells over a row of dashes")
    for _ in range(30):
        if note.read() == text:
            break
        note.keys("Control+z")
        DRIVE.settled(page)
    note.reads(text, "undoing it all")
def wide(page) -> None:
    note = Note(DRIVE, page, f"{WIDE}\n\n> {WIDE.replace(chr(10), chr(10) + '> ')}\n\nend§")
    page.locator(".cm-content td").nth(8).wait_for()
    for at in range(2):
        page.locator(".cm-content .orden-table").nth(at).locator("td").first.focus()
    for scroller, table in ((".cm-scroller", ".orden-table-scroll"), (".scroller:has(article.orden-write)", ".reading-table")):
        spill = page.evaluate("(one) => { const box = document.querySelector(one); return box.scrollWidth - box.clientWidth }", scroller)
        check(spill <= 1, f"a wide table pushes the whole note {spill}px sideways in {scroller}")
        last = f"(() => {{ const box = document.querySelector('{table}'); for (const one of [box, box.querySelector('table')]) one.scrollLeft = 9999; return [...box.querySelectorAll('th')].at(-1).getBoundingClientRect().right - innerWidth }})()"
        if not DRIVE.waited(page, f"{last} <= 1", f"the last column of a wide table in {scroller}", 5):
            DRIVE.say(f"it stays {page.evaluate(last)}px past the window")
        if scroller == ".cm-scroller":
            DRIVE.reading(page)
    seen = """(() => {
      const box = [...document.querySelectorAll('blockquote .reading-table')].at(-1)
      const last = [...box.querySelectorAll('th')].at(-1)
      last.scrollIntoView({ block: 'center', inline: 'end' })
      const { right, top, height } = last.getBoundingClientRect()
      return last.contains(document.elementFromPoint(right - 3, top + height / 2))
    })()"""
    DRIVE.waited(page, seen, "the last column of a wide table in a quote to be seen", 5)
@DRIVE.part(**kit.DESK)
def wide_desk(page) -> None:
    wide(page)
@DRIVE.part(**kit.PHONE)
def wide_phone(page) -> None:
    wide(page)
@DRIVE.part(viewport={"width": 1180, "height": 1000})
def pictures(page) -> None:
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")
    for at, name in enumerate(FILES):
        kit.put(page, f"{root}/Pics/{name}", kit.png(141 + at, 90), "image/png")
    for at in range(60):
        kit.put(page, f"{root}/Pics/long {at}.png", kit.png(160, 60 + at % 7 * 30), "image/png")
    page.evaluate("() => window.ordenApp.links.build(window.ordenApp.workspace.activeSpace.root)")
    held = "| Picture | Words |\n| --- | --- |\n" + "".join(f"| {one} | row {at} |\n" for at, one in enumerate(PICTURES))
    many = "| Words | Picture |\n| --- | --- |\n" + "".join(f"| row {at} | ![[long {at % 60}.png]] |\n" for at in range(400))
    DRIVE.seed(page, f"# Small\n\n{held}\nend\n", f"# Big\n\n{many}\nend\n", folder="Trip")
    DRIVE.open_note(page, "Small")
    shown = "[...document.querySelectorAll('td img')].filter((one) => one.getClientRects().length && one.naturalWidth > 1).map((one) => one.naturalWidth).join()"
    every = ",".join(str(141 + at) for at in range(len(FILES)))
    DRIVE.waited(page, f"{shown} === '{every}'", "every spelling of a picture in a cell", 15)
    DRIVE.reading(page)
    DRIVE.waited(page, f"{shown} === '{every}'", "every spelling of a picture in a cell, read", 15)
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    DRIVE.waited(page, f"{shown} === '{every}'", "the pictures back in the editor", 15)
    one = cell(page, 3)
    one.locator("img").click()
    check(one.inner_text() == PICTURES[3], f"a pressed picture shows {one.inner_text()!r}, not its source")
    page.keyboard.press("End")
    page.keyboard.type(" new")
    page.keyboard.press("Escape")
    DRIVE.waited(page, f"window.orden.state.doc.toString().includes({json.dumps(PICTURES[3] + ' new')})", "words typed after a picture", 5)
    DRIVE.open_note(page, "Big")
    page.locator(".cm-content td img").first.wait_for()
    page.evaluate("() => { const one = window.orden.scrollDOM; one.scrollTop = one.scrollHeight * 0.6 }")
    page.wait_for_timeout(1000)
    loaded = page.locator(".cm-content td img").count()
    check(0 < loaded <= 200, f"{loaded} pictures were loaded for one screen of a table")
    page.mouse.move(*middle(page.locator(".cm-scroller")))
    hold = """() => {
      window.heldRow = [...document.querySelectorAll('.cm-content tr[data-row]')].find((one) => one.getBoundingClientRect().bottom > 400)
      return window.heldRow.getBoundingClientRect().top
    }"""
    for step in (-240,) * 12:
        top = page.evaluate(hold)
        page.mouse.wheel(0, step)
        page.wait_for_timeout(150)
        now = page.evaluate("() => window.heldRow.isConnected ? window.heldRow.getBoundingClientRect().top : null")
        check(now is None or abs(now - top + step) <= 4, f"pictures arriving in a table moved the screen from {top} to {now} for a step of {step}")
raise SystemExit(DRIVE.play("table cells are drawn as they are read, written in, moved, picked and scrolled"))
