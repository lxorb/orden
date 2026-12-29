import re
from typing import Any
from playwright.sync_api import ConsoleMessage, Page
import harness
from harness import Drive
from kit import DESK
from tabs_kit import WS

DRIVE = Drive(__file__)
PAGE = "https://frames.example.test/plan?a=1&b=2"
NOTE = f"""# Frames

A page somewhere else, framed by hand:

<iframe src="{PAGE}" height="240"></iframe>

A block with scripts:

<div id="dial" onclick="this.textContent = 'it ran'">nothing yet</div>
<script>document.getElementById('dial').textContent = 'it ran'</script>
<script type="module">document.getElementById('dial').textContent = 'it ran'</script>

<style>body {{ letter-spacing: 9px }}</style>
<div id="over" style="position: fixed; inset: 0; pointer-events: none"></div>

![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)
"""
CARDS = "['.embed-web', '.embed-page', 'iframe'].map((one) => document.querySelectorAll(one).length).join()"
OUTSIDE = (
    "performance.getEntriesByType('resource').map((one) => one.name)"
    ".filter((name) => !name.startsWith(location.origin) && !name.startsWith('data:') && !name.startsWith('blob:'))"
)
def policy() -> str:
    html = (harness.DIST / "index.html").read_text(encoding="utf-8")
    found = re.search(r'http-equiv="Content-Security-Policy"\s*content="([^"]*)"', html, re.IGNORECASE)
    if not found:
        raise SystemExit("the built index.html declares no policy to serve")
    return re.sub(r"\s+", " ", found.group(1)).strip()
def walk(page: Page, engine: str) -> None:
    def told(message: ConsoleMessage) -> None:
        if "Content Security Policy" in message.text or "Content-Security-Policy" in message.text:
            DRIVE.wrong(f"{engine}: the policy was broken: {message.text[:200]}")
    page.on("console", told)
    DRIVE.open(page, origin=DRIVE.server.origin("127.0.0.1") if engine == "webkit" and DRIVE.server else None)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Frames")
    if not DRIVE.waited(page, f"{CARDS} === '2,1,0'", f"{engine}: a page and a video as cards, none loaded"):
        DRIVE.say(f"the cards, pages and frames are {page.evaluate(CARDS)}")
    outside = page.evaluate(f"() => {OUTSIDE}")
    DRIVE.check(not outside, f"{engine}: opening the note fetched {outside[:4]}")
    page.evaluate(f"() => {WS}.toggleReading()")
    DRIVE.wait_for(
        page, f"document.querySelector('.read, article.orden-write') && {CARDS} === '2,1,0'", f"{engine}: the same cards in reading"
    )
    DRIVE.check(
        page.evaluate("getComputedStyle(document.body).letterSpacing") != "9px", f"{engine}: a note's rules reach the app"
    )
    over, words = page.locator("[id=over]").bounding_box(), page.locator("article.orden-write").bounding_box()
    DRIVE.check(over == words, f"{engine}: a fixed part of a note is at {over}, the note at {words}")
    page.locator("#dial").click()
    page.locator(".embed-page").click()
    frame = page.locator(".embed-page iframe")
    frame.wait_for()
    DRIVE.check(frame.get_attribute("src") == PAGE, f"{engine}: the page's frame points elsewhere")
    DRIVE.check(
        frame.get_attribute("sandbox") == "allow-scripts", f"{engine}: the page runs in {frame.get_attribute('sandbox')!r}"
    )
    DRIVE.check(
        page.locator("#dial").text_content() == "nothing yet", f"{engine}: a script of the note ran, or its HTML is not drawn"
    )
    DRIVE.check(
        "getElementById" not in page.locator(".read, article.orden-write").first.inner_text(), f"{engine}: a script is drawn as words"
    )
def drive(play: Any) -> None:
    DRIVE.header("Content-Security-Policy", policy())
    for engine in ("chromium", "webkit"):
        DRIVE.say(f"-- {engine}")
        browser = DRIVE.browser(play) if engine == "chromium" else harness.answering(play.webkit.launch())
        walk(DRIVE.page(browser, **DESK), engine)
        browser.close()
raise SystemExit(
    DRIVE.run(drive, "a frame waits for a press, a script in a note never runs, and the policy holds", playwright=True)
)
