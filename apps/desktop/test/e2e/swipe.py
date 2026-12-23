from playwright.sync_api import Browser, Page
from harness import ROOT, Drive
from kit import DESK
from tabs_kit import WS, front_is

NEEDS = ("chromium",)
DRIVE = Drive(__file__)
SCRIPT = (ROOT / "apps" / "desktop" / "src-tauri" / "crates" / "web" / "src" / "web_swipe.js").read_text(
    encoding="utf-8"
)
HEARS = "performance.getEntriesByType('resource').some((one) => /\\/swipes-[^/]*\\.js$/.test(one.name))"
ARROW = "(() => { const one = document.querySelector('.orden-swipe'); return !one ? 'none' : one.classList.contains('armed') ? 'armed' : 'half' })()"
HEARD = "window.addEventListener('wheel', () => { window.__wheeled = performance.now() }, { capture: true, passive: true });"
OVER = "performance.now() - (window.__wheeled ?? -1000) > 600"
HOLD = """
(across) => {
  const at = document.querySelector('.cm-content')
  const step = (dx) => at.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaMode: 0, bubbles: true }))
  for (let one = 0; one < 30; one++) step(-across)
  window.__holding = setInterval(() => step(-0.001), 30)
}
"""
WIDE = "| a | b |\n|---|---|\n| " + "longword" * 60 + " | y |\n"
PAGE = """<!doctype html>
<style>body { margin: 0 } #row, #map { width: 400px; height: 80px; overflow-x: auto; white-space: nowrap }
#row div { display: inline-block; width: 900px; height: 60px }</style>
<p id="words">Words.</p><div id="row"><div></div></div><div id="map">A map.</div>
<script>
window.said = []
window.ordenSwiped = (words) => window.said.push(JSON.parse(words))
document.getElementById('row').scrollLeft = 300
document.getElementById('map').addEventListener('wheel', (event) => event.preventDefault(), { passive: false })
</script><script>""" + SCRIPT + "</script>"
def sweep(page: Page, selector: str, across: float, down: float = 0) -> None:
    DRIVE.wait_for(page, OVER, "the last sweep to be over")
    box = page.locator(selector).first.bounding_box()
    assert box
    tools = page.context.new_cdp_session(page)
    tools.send("Input.synthesizeScrollGesture", {
        "x": box["x"] + min(box["width"] / 2, 300), "y": box["y"] + min(box["height"] / 2, 120), "xDistance": across,
        "yDistance": down, "gestureSourceType": "mouse", "speed": 1200, "preventFling": True,
    })
    tools.detach()
def stays(page: Page, name: str, what: str) -> None:
    DRIVE.wait_for(page, f"{ARROW} === 'none'", "the sweep to be over")
    DRIVE.wait_for(page, OVER, "what decides the sweep to have decided")
    front_is(DRIVE, page, name, what)
def trail(page: Page) -> None:
    DRIVE.open(page)
    DRIVE.seed(page, "# Alpha\n\nThe first note.\n", f"# Beta\n\nThe second note.\n\n{WIDE}")
    for name in ("Alpha", "Beta"):
        page.evaluate(
            f"async (name) => {WS}.open({WS}.files.find((one) => one.name === name).path, {{ preview: true }})", f"{name}.md"
        )
        front_is(DRIVE, page, name, "opened in the one tab")
    DRIVE.wait_for(page, HEARS, "what hears a sweep")
    page.locator(".orden-table-scroll").wait_for()
@DRIVE.part(bare=True)
def back_and_forward(browser: Browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(f"performance.setResourceTimingBufferSize(10000); {HEARD}")
    trail(page)
    words = ".cm-content .cm-line"
    page.evaluate("() => { document.querySelector('.orden-table-scroll').scrollLeft = 4 }")
    sweep(page, ".orden-table-scroll", 400)
    stays(page, "Beta", "a sweep that scrolls a table is the table's")
    along = page.evaluate("() => document.querySelector('.orden-table-scroll').scrollLeft")
    DRIVE.check(along < 1, f"the sweep left the table {along} px along")
    page.evaluate(HOLD, 7)
    DRIVE.wait_for(page, f"{ARROW} === 'half'", "the arrow half way along a sweep")
    page.evaluate("() => clearInterval(window.__holding)")
    stays(page, "Beta", "a sweep let go half way")
    page.evaluate(HOLD, 14)
    DRIVE.wait_for(page, f"{ARROW} === 'armed'", "the arrow to be ready at the end of a sweep")
    page.evaluate("() => clearInterval(window.__holding)")
    front_is(DRIVE, page, "Alpha", "a sweep to its end goes back")
    DRIVE.wait_for(page, f"{ARROW} === 'none'", "the arrow gone")
    sweep(page, words, -700)
    front_is(DRIVE, page, "Beta", "a sweep to the left goes forward")
    sweep(page, words, 700)
    front_is(DRIVE, page, "Alpha", "a sweep to the right goes back")
@DRIVE.part(bare=True)
def switched_off(browser: Browser) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(
        f"performance.setResourceTimingBufferSize(10000); {HEARD} localStorage.setItem('orden:swipe', 'off')"
    )
    trail(page)
    sweep(page, ".cm-content .cm-line", 700)
    stays(page, "Beta", "a sweep with swiping switched off")
@DRIVE.part(bare=True)
def what_a_web_page_leaves_over(browser: Browser) -> None:
    page = DRIVE.page(browser, **DESK)
    def heard(selector: str, across: float, down: float = 0) -> list[dict[str, float]]:
        page.set_content(PAGE)
        sweep(page, selector, across, down)
        DRIVE.wait_for(page, "window.said.length", f"what the page says of a sweep over {selector}")
        DRIVE.settled(page)
        return page.evaluate("() => window.said")  # type: ignore[no-any-return]
    plain = heard("#words", 100)
    DRIVE.check(
        not any(one.get("l") or one.get("r") for one in plain), f"words that scroll nowhere kept a sweep: {plain}"
    )
    DRIVE.check(sum(one["dx"] for one in plain) < 0, f"a sweep to the right was said the other way: {plain}")
    DRIVE.check(all(one.get("l") for one in heard("#row", 100)), "a scroller with room to the left left its sweep over")
    DRIVE.check(
        all(one.get("l") and one.get("r") for one in heard("#map", 100)), "a map that took the wheel left its sweep over"
    )
    down = heard("#words", 60, 400)
    DRIVE.check(
        len(down) == 1 and abs(down[0]["dy"]) > 2.5 * abs(down[0]["dx"]), f"a scroll down that drifted was said as a sweep: {down}"
    )
raise SystemExit(DRIVE.play("sweeps go back and forward, and only where they should"))
