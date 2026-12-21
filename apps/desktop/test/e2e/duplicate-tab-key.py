from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
AGENTS = {
    "windows": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36",
    "linux": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36",
}
STRIP = """() => {
  const ws = window.ordenApp.workspace
  return {
    tabs: ws.tabsIn(ws.panes.focusedId).map((one) => ({ id: one.id, name: one.note?.name ?? null })),
    active: ws.activeTabId,
    text: ws.active?.doc ?? null,
  }
}"""
def duplicates(browser: Browser, system: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1200, "height": 800}, user_agent=AGENTS[system])
    DRIVE.open(page)
    DRIVE.seed(page, "# One\n\nWords.\n", "# Two\n\nMore words.\n")
    DRIVE.open_note(page, "Two")
    DRIVE.open_note(page, "One")
    page.locator(".cm-content").first.click()
    before = page.evaluate(STRIP)
    at = [one["id"] for one in before["tabs"]].index(before["active"])
    page.keyboard.press("Alt+Shift+D")
    count = len(before["tabs"]) + 1
    wait_for(page, f"({STRIP})().tabs.length === {count}", f"[{system}] one tab more after Alt+Shift+D")
    after = page.evaluate(STRIP)
    names = [one["name"] for one in after["tabs"]]
    say(f"[{system}] the strip went from {[one['name'] for one in before['tabs']]} to {names}")
    copy = after["tabs"][at + 1]
    if copy["id"] in [one["id"] for one in before["tabs"]]:
        wrong(f"[{system}] no new tab right after the one in front")
    if copy["name"] != before["tabs"][at]["name"]:
        wrong(f"[{system}] the tab right after holds {copy['name']!r}, not {before['tabs'][at]['name']!r}")
    if [one for one in after["tabs"] if one["id"] != copy["id"]] != before["tabs"]:
        wrong(f"[{system}] the other tabs moved")
    if after["active"] != copy["id"]:
        wrong(f"[{system}] the copy is not in front")
    if after["text"] != before["text"]:
        wrong(f"[{system}] the note changed under the key: {before['text']!r} to {after['text']!r}")
    page.close()
def drive(browser: Browser) -> None:
    for system in AGENTS:
        duplicates(browser, system)
raise SystemExit(DRIVE.run(drive, "Alt+Shift+D duplicates the tab in front"))
