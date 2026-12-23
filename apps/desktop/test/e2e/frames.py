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

A block that does something:

<div id="dial">nothing yet</div>
<script type="text/template" id="kept">a template, never run</script>
<script>
document.getElementById('dial').textContent = 'it ran'
document.body.style.height = '300px'
</script>
<script type="module">
document.getElementById('dial').title = 'ran'
</script>

![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)

```js
console.log('the fence ran')
6 * 7
```
"""
CARDS = "['.embed-web', '.embed-page', '.embed-html', 'iframe'].map((one) => document.querySelectorAll(one).length).join()"
OUTSIDE = (
    "performance.getEntriesByType('resource').map((one) => one.name)"
    ".filter((name) => !name.startsWith(location.origin) && !name.startsWith('data:') && !name.startsWith('blob:'))"
)
RUNNER = "iframe[title='Orden runner']"
def policy() -> str:
    html = (harness.DIST / "index.html").read_text(encoding="utf-8")
    found = re.search(r'http-equiv="Content-Security-Policy"\s*content="([^"]*)"', html, re.IGNORECASE)
    if not found:
        raise SystemExit("the built index.html declares no policy to serve")
    return re.sub(r"\s+", " ", found.group(1)).strip()
def held(page: Page, card: str) -> Any:
    page.locator(card).scroll_into_view_if_needed()
    page.locator(card).click()
    frame = page.locator(f"{card} iframe")
    frame.wait_for()
    DRIVE.check(
        frame.get_attribute("sandbox") == "allow-scripts", f"{card} runs in the sandbox {frame.get_attribute('sandbox')!r}"
    )
    return frame
def walk(page: Page, engine: str) -> None:
    def told(message: ConsoleMessage) -> None:
        if "Content Security Policy" in message.text or "Content-Security-Policy" in message.text:
            DRIVE.wrong(f"{engine}: the policy was broken: {message.text[:200]}")
    page.on("console", told)
    DRIVE.open(page, origin=DRIVE.server.origin("127.0.0.1") if engine == "webkit" and DRIVE.server else None)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Frames")
    if not DRIVE.waited(page, f"{CARDS} === '3,1,1,0'", f"{engine}: a page, a block and a video as cards, none loaded"):
        DRIVE.say(f"the cards, pages, blocks and frames are {page.evaluate(CARDS)}")
    outside = page.evaluate(f"() => {OUTSIDE}")
    DRIVE.check(not outside, f"{engine}: opening the note fetched {outside[:4]}")
    page.evaluate(
        "() => { const at = window.orden.state.doc.toString().indexOf('the fence ran'); window.orden.focus();"
        " window.orden.dispatch({ selection: { anchor: at } }) }"
    )
    page.keyboard.press("Control+Enter")
    said = "[...document.querySelectorAll('.orden-run-line')].map((one) => one.textContent).join('|')"
    DRIVE.wait_for(
        page, f"{said}.includes('the fence ran') && {said}.includes('42')", f"{engine}: the fence to print and answer"
    )
    page.locator(RUNNER).wait_for(state="detached")
    page.evaluate(f"() => {WS}.toggleReading()")
    DRIVE.wait_for(
        page, f"document.querySelector('.read, article.orden-write') && {CARDS} === '3,1,1,0'", f"{engine}: the same cards in reading"
    )
    DRIVE.check(held(page, ".embed-page").get_attribute("src") == PAGE, f"{engine}: the page's frame points elsewhere")
    block = held(page, ".embed-html")
    DRIVE.check(block.get_attribute("src") is None, f"{engine}: the block's frame fetches a page")
    inside = page.frame_locator(".embed-html iframe")
    inside.locator("#dial[title=ran]", has_text="it ran").wait_for()
    DRIVE.check(
        inside.locator("#kept").text_content() == "a template, never run", f"{engine}: a template in the block was run"
    )
    height = "document.querySelector('.embed-html').style.getPropertyValue('--embed-height').trim()"
    DRIVE.wait_for(page, f"['300px', '301px'].includes({height})", f"{engine}: the block's card to take its height")
def drive(play: Any) -> None:
    DRIVE.header("Content-Security-Policy", policy())
    for engine in ("chromium", "webkit"):
        DRIVE.say(f"-- {engine}")
        browser = DRIVE.browser(play) if engine == "chromium" else harness.answering(play.webkit.launch())
        walk(DRIVE.page(browser, **DESK), engine)
        browser.close()
raise SystemExit(
    DRIVE.run(drive, "a frame waits for a press, a block runs in a sandbox, and the policy holds", playwright=True)
)
