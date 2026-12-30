from playwright.sync_api import Page
import canvas_kit as ck
from harness import Drive
from kit import DESK
from tabs_kit import WS, choose

DRIVE = Drive(__file__)
KEPT = "window.left = []; window.open = (url) => { window.left.push(String(url)); return null }"
SITE = "https://svelte.dev/docs"
WIKI = "https://wikipedia.com/"
FILM = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
NOTE = (
    f"# Kestrel\n\nWritten up at [Svelte]({SITE}), kept by [the keeper](mailto:keeper@example.com).\n\n"
    "See [the wiki](https:://wikipedia.com/) or [a file](file:///etc/passwd).\n\n"
    "| where |\n| --- |\n| [the wiki](https:://wikipedia.com/) |\n\nend\n"
)
PAGES = f"{WS}.tabs.filter((one) => one.kind === 'web').map((one) => one.address).join(' ')"
def pressed(page: Page, link: str, address: str, front: bool, *keys: str, button: str = "left") -> None:
    how = f"{'+'.join(keys)} {button} on {link}"
    page.locator(f"{link}:visible").first.click(modifiers=list(keys), button=button)  # type: ignore[arg-type]
    opened(page, how, address, front)
def opened(page: Page, how: str, address: str, front: bool) -> None:
    DRIVE.waited(page, f"{PAGES} === '{address}'", f"{how} to open {address}", 10)
    kind = page.evaluate(f"() => {WS}.active.kind")
    DRIVE.check((kind == "web") == front, f"{how}: a {kind} is in front")
    page.evaluate(f"() => {{ for (const one of [...{WS}.tabs]) if (one.kind === 'web') {WS}.close(one.id) }}")
@DRIVE.part(**DESK)
def cards(page: Page) -> None:
    text = f"[Svelte]({SITE}) [[Heron#Later]] [new](Crane.md) [top](#top)\n\n![Film]({FILM})"
    DRIVE.seed(page, "# Heron\n\n" + "water\n\n" * 60 + "## Later\n\nend\n")
    names = f"{WS}.notes.map((one) => one.name).join()"
    for kind in ("canvas", "notebook"):
        if kind == "canvas":
            ck.board(DRIVE, page, ck.card("a", text, 0, 0, 400, 320))
        else:
            ck.notebook(DRIVE, page)
            page.locator('.cluster:visible button[aria-label="Text"]').first.click()
            page.mouse.click(*ck.middle(page, -100, -100))
            page.locator(".node:visible .cm-content").wait_for()
            page.keyboard.insert_text(text)
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")
        ck.still(DRIVE, page)
        web, note, new = (f".node .orden-rendered a[href{one}]" for one in ("^='https://svelte'", "^='Heron'", "^='Crane'"))
        page.locator(f"{web}:visible").click()
        page.locator(".node.picked:visible").wait_for()
        DRIVE.check(page.evaluate(f"{PAGES} === ''"), f"{kind}: a plain click followed a link")
        hand = f"getComputedStyle([...document.querySelectorAll(\"{web}\")].find((one) => one.getClientRects().length)).cursor === 'pointer'"
        DRIVE.check(not page.evaluate(hand), f"{kind}: the hand shows before a click would follow")
        page.keyboard.down("Control")
        DRIVE.check(page.evaluate(hand), f"{kind}: no hand while Ctrl is held")
        page.keyboard.up("Control")
        page.locator(".node .orden-rendered a:visible", has_text="top").click(modifiers=["Control"])
        pressed(page, web, SITE, False, "Control")
        page.evaluate("() => addEventListener('mouseup', (event) => { window.pastes = !event.defaultPrevented }, { once: true })")
        pressed(page, web, SITE, False, button="middle")
        DRIVE.check(page.evaluate("window.pastes === false"), f"{kind}: the middle button on a link pastes")
        pressed(page, web, SITE, True, "Control", "Shift")
        box = page.locator(f"{web}:visible").bounding_box()
        x, y = box["x"] + 10, box["y"] + box["height"] / 2
        ck.drag(page, (x, y), (x + 60, y + 40))
        moved = page.locator(f"{web}:visible").bounding_box()
        by = [round(moved[one] - box[one]) for one in ("x", "y")]
        DRIVE.check(by == [60, 40], f"{kind}: a card carried by its link went {by}")
        for keys, front in (("Control+Enter", False), ("Enter", True)):
            page.locator(f"{web}:visible").focus()
            page.keyboard.press(keys)
            opened(page, f"{kind}: {keys}", SITE, front)
        pressed(page, ".node .embed-play", FILM, False, button="middle")
        page.locator(".node .embed-play:visible").focus()
        page.keyboard.press("Enter")
        page.locator(".node .embed-web[data-loaded]:visible").wait_for()
        DRIVE.check(page.evaluate(f"{PAGES} === ''"), f"{kind}: playing a film opened its page as well")
        page.locator(f"{new}:visible").click(modifiers=["Control"])
        DRIVE.waited(page, f"{names}.includes('Crane')", f"{kind}: the note a link names made", 10)
        page.locator(f"{note}:visible").click(modifiers=["Control", "Shift"])
        DRIVE.waited(page, f"{WS}.active.name.startsWith('Heron')", f"{kind}: the linked note in front", 10)
        page.locator(".cm-line:visible", has_text="Later").wait_for()
        DRIVE.check(len(page.context.pages) == 1, f"{kind}: a link opened a window of the browser")
def reading(page: Page, on: bool) -> None:
    page.evaluate(f"() => {WS}.toggleReading()")
    page.locator(".read a").first.wait_for(state="visible" if on else "detached")
@DRIVE.part(bare=True)
def links(browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(KEPT)
    DRIVE.open(page)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Kestrel")
    written = page.evaluate(f"() => {WS}.active.note.text")
    link = f".orden-link[data-href='{SITE}']"
    pressed(page, link, SITE, False, "Control")
    pressed(page, link, SITE, False, button="middle")
    pressed(page, link, SITE, True, "Control", "Shift")
    for loose in (".cm-line .orden-link[data-href*='wikipedia']", "td a"):
        pressed(page, loose, WIKI, False, "Control")
    page.locator(link).click(button="right")
    choose(page, "Open in the browser")
    page.locator(".orden-link[data-href^='mailto:']").click(modifiers=["Control"])
    DRIVE.wait_for(
        page, f"window.left.join(' ') === '{SITE} mailto:keeper@example.com'", "the browser and the mail to be asked"
    )
    page.locator(".orden-link[data-refused]").first.click(modifiers=["Control"])
    page.locator("p:not(.orden-said)", has_text="This link can\u2019t be opened").wait_for()
    DRIVE.check(page.evaluate(f"() => window.left.length === 2 && {PAGES} === ''"), "a file: link left the note")
    DRIVE.check(page.evaluate(f"() => {WS}.active.note.text") == written, "opening a link changed the note")
    reading(page, True)
    anchor = f".read a[href='{SITE}']"
    pressed(page, anchor, SITE, True)
    pressed(page, anchor, SITE, True, "Shift")
    pressed(page, anchor, SITE, False, "Control")
    pressed(page, anchor, SITE, False, button="middle")
    reading(page, False)
    page.evaluate(f"() => {WS}.itemMeta.set({WS}.active.path, {{ locked: 'true' }})")
    DRIVE.wait_for(page, "window.orden.state.readOnly", "the note locked")
    pressed(page, link, SITE, True)
raise SystemExit(DRIVE.play("a link opens where it was asked to, and the note stays as it was"))
