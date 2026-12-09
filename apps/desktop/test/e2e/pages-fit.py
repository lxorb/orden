from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PHONE = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
TABLET = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
SEEN = """
() => [...document.querySelectorAll('.pages')].filter((one) => one.getClientRects().length > 0).map((host) => {
  const pane = host.getBoundingClientRect()
  const sheets = [...host.querySelectorAll('.sheet')].map((one) => one.getBoundingClientRect())
  const sheet = sheets.reduce((most, one) => (Math.abs(one.top - pane.top - 28) < Math.abs(most.top - pane.top - 28) ? one : most))
  return {
    width: host.clientWidth,
    height: host.clientHeight,
    scale: sheet.width / 794,
    top: Math.round(sheet.top - pane.top),
    middle: Math.round((sheet.left + sheet.right) / 2 - (pane.left + pane.right) / 2),
  }
})
"""
def fitting(seen: dict[str, Any], phone: bool) -> float:
    across = (seen["width"] - 56) / 794
    return across if phone else min(across, 1.15, (seen["height"] - 56) / (0.6 * 1123))
def shown(page: Page) -> list[dict[str, Any]]:
    page.wait_for_timeout(700)
    return page.evaluate(SEEN)
class Notebook:
    def __init__(self, browser: Browser, name: str, width: int, height: int, agent: str | None = None) -> None:
        extra = {"user_agent": agent, "has_touch": True, "is_mobile": True} if agent else {}
        self.page = DRIVE.page(browser, viewport={"width": width, "height": height}, **extra)
        self.name, self.phone, self.chosen = name, agent == PHONE, 0.0
        DRIVE.open(self.page)
        wait_for(self.page, "window.ordenApp.workspace.spaces.length > 0", "a space")
        self.note = f"{self.page.evaluate('() => window.ordenApp.workspace.activeSpace.root')}/Fit.pages"
        self.page.evaluate("() => window.ordenApp.workspace.createPages(window.ordenApp.workspace.activeSpace.root, 'Fit.pages')")
        self.ready()
        self.page.evaluate("() => { const s = window.ordenApp.pages.current.store; s.addPage(); s.addPage() }")
    def ready(self) -> None:
        wait_for(self.page, "!!window.ordenApp.pages.current?.store.framed", "the notebook")
    def store(self, script: str) -> Any:
        return self.page.evaluate(f"() => {{ const s = window.ordenApp.pages.current.store; return {script} }}")
    def app(self, script: str) -> None:
        self.page.evaluate(f"async () => {{ const w = window.ordenApp.workspace; {script} }}")
    def size(self, width: int, height: int) -> None:
        self.page.set_viewport_size({"width": width, "height": height})
    def check(self, when: str, panes: int = 1) -> None:
        seen = shown(self.page)
        if len(seen) != panes:
            wrong(f"{self.name}, {when}: {len(seen)} notebooks shown, not {panes}")
        for one in seen:
            wanted = self.chosen or fitting(one, self.phone)
            said = f"{self.name}, {when}: {one}, wanted {wanted:.3f}"
            say(said)
            if abs(one["scale"] - wanted) > 0.005:
                wrong(f"{said}: {'the chosen zoom was taken away' if self.chosen else 'not fitted to its pane'}")
            if abs(one["top"] - 28) > 3:
                wrong(f"{said}: the page's top left the top of the pane")
            if 794 * one["scale"] < one["width"] and abs(one["middle"]) > 2:
                wrong(f"{said}: the page is off the middle")
def panes_and_windows(note: Notebook) -> None:
    note.check("opened")
    for number in (1, 2):
        note.store(f"s.turnTo({number})")
        note.check(f"page {number}")
        note.app("w.panel = null")
        note.check("sidebar closed")
        note.app("w.panel = 'tree'")
        note.check("sidebar open")
        note.size(900, 620)
        note.check("a smaller window")
        note.size(1920, 1080)
        note.check("the whole screen")
        note.size(1280, 800)
        note.check("back from the whole screen")
        note.app("w.newTab()")
        wait_for(note.page, "window.ordenApp.workspace.active?.kind !== 'pages'", "another tab")
        note.app("w.panel = null")
        note.size(1000, 700)
        note.page.wait_for_timeout(500)
        note.app("w.activate(w.tabs.find((one) => one.kind === 'pages').id)")
        note.ready()
        note.check("back from another tab, the window smaller")
        note.size(1280, 800)
        note.check("the window as it was")
    note.app("w.panes.fills = w.active.paneId")
    note.check("filling the window")
    note.app("w.panes.fills = null")
    for along in ("row", "column"):
        note.app(f"w.split('{along}')")
        note.check(f"split by {along}", 2)
        note.app("w.close(w.active.id)")
        note.check("the split closed")
    note.page.keyboard.press("Control+Shift+P")
    note.page.keyboard.type("Duplicate tab")
    note.page.wait_for_timeout(500)
    note.page.keyboard.press("Enter")
    wait_for(note.page, "window.ordenApp.workspace.tabs.filter((one) => one.kind === 'pages').length === 2", "the copy")
    note.check("its tab copied")
    note.size(1500, 900)
    note.page.reload()
    note.ready()
    note.check("after a restart in a wider window")
KEYBOARD = """
(height) => {
  if (height) Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - height })
  else delete visualViewport.height
  visualViewport.dispatchEvent(new Event('resize'))
}
"""
def keyboard(note: Notebook) -> None:
    note.store("s.turnTo(1)")
    was = shown(note.page)[0]
    note.page.evaluate(KEYBOARD, 330)
    note.chosen = was["scale"]
    note.check("the keyboard up")
    if shown(note.page)[0]["height"] >= was["height"]:
        wrong(f"{note.name}: the keyboard took no room")
    note.page.evaluate(KEYBOARD, 0)
    note.check("the keyboard down")
    low = (was["height"] - 80 - 28) / was["scale"]
    note.store(
        f"s.edit({{ ...s.canvas, nodes: [...s.canvas.nodes, {{ id: 'low', type: 'text', text: 'low', x: 0, y: {low}, width: 120, height: 40 }}] }}), s.editing = 'low'"
    )
    note.page.evaluate(KEYBOARD, 330)
    note.page.wait_for_timeout(700)
    bottom = note.store("s.pane.height / 2 + (s.canvas.nodes.find((one) => one.id === 'low').y + 40 - s.camera.y) * s.camera.scale - s.pane.height")
    say(f"{note.name}: the words written end {bottom:.0f} px from the keyboard")
    if bottom > -20:
        wrong(f"{note.name}: the keyboard covers the words written ({bottom:.0f})")
    note.page.evaluate(KEYBOARD, 0)
def drive(browser: Browser) -> None:
    for chosen in (0.0, 0.8):
        note = Notebook(browser, "chosen" if chosen else "fitted", 1280, 800)
        if chosen:
            note.store(f"s.zoomTo({chosen}), s.turnTo(1)")
        note.chosen = chosen
        panes_and_windows(note)
        note.page.context.close()
    for name, agent, width, height in (("phone", PHONE, 390, 844), ("tablet", TABLET, 820, 1180)):
        for chosen in (0.0, 0.5):
            note = Notebook(browser, f"{name} {'chosen' if chosen else 'fitted'}", width, height, agent)
            if chosen:
                note.store(f"s.zoomTo({chosen}), s.turnTo(1)")
            note.chosen = chosen
            for number in (1, 2):
                note.store(f"s.turnTo({number})")
                note.check(f"page {number}")
                note.size(height, width)
                note.check("turned on its side")
                note.size(width, height)
                note.check("turned back")
            keyboard(note)
            note.page.context.close()
raise SystemExit(DRIVE.run(drive, "a notebook nobody zoomed fits its pane however the pane changes, a chosen zoom stays, and the page read stays at the top"))
