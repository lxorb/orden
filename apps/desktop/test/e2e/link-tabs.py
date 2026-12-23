from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, choose

DRIVE = Drive(__file__)
KEPT = "window.left = []; window.open = (url) => { window.left.push(String(url)); return null }"
SITE = "https://svelte.dev/docs"
WIKI = "https://wikipedia.com/"
NOTE = (
    f"# Kestrel\n\nWritten up at [Svelte]({SITE}), kept by [the keeper](mailto:keeper@example.com).\n\n"
    "See [the wiki](https:://wikipedia.com/) or [a file](file:///etc/passwd).\n\n"
    "| where |\n| --- |\n| [the wiki](https:://wikipedia.com/) |\n\nend\n"
)
PAGES = f"{WS}.tabs.filter((one) => one.kind === 'web').map((one) => one.address).join(' ')"
def pressed(page: Page, link: str, address: str, front: bool, *keys: str, button: str = "left") -> None:
    how = f"{'+'.join(keys)} {button} on {link}"
    page.locator(f"{link}:visible").first.click(modifiers=list(keys), button=button)  # type: ignore[arg-type]
    DRIVE.waited(page, f"{PAGES} === '{address}'", f"{how} to open {address}", 10)
    kind = page.evaluate(f"() => {WS}.active.kind")
    DRIVE.check((kind == "web") == front, f"{how}: a {kind} is in front")
    page.evaluate(f"() => {{ for (const one of [...{WS}.tabs]) if (one.kind === 'web') {WS}.close(one.id) }}")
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
    written = page.evaluate(f"() => {WS}.active.note.latest")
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
    DRIVE.check(page.evaluate(f"() => {WS}.active.note.latest") == written, "opening a link changed the note")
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
