from typing import Any
import kit
from harness import Drive
from look_kit import sides, still

DRIVE = Drive(__file__)
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
OVER = """
() => {
  const web = document.querySelector('.web')
  const r = web.getBoundingClientRect()
  const top = r.top + (web.querySelector('.head')?.getBoundingClientRect().height ?? 0)
  const strange = []
  for (const x of [0.08, 0.5, 0.92])
    for (const y of [0.08, 0.5, 0.92]) {
      const on = document.elementFromPoint(r.left + r.width * x, top + (r.bottom - top) * y)
      if (!web.contains(on) && !on?.closest('[data-notices] > *')) strange.push(on?.className || on?.tagName || 'nothing')
    }
  return { strange, height: Math.round(r.bottom - top) }
}
"""
PUSHED = r"""
() => {
  const nags = /sign in to|sign up|log in to|(create|make) an account|turn on sync|keep your notes|on every device|(get|download) the app/i
  const found = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if (nags.test(node.textContent) && !node.parentElement.closest('.cm-editor') && node.parentElement.checkVisibility()) found.push(node.textContent)
  return found
}
"""
UNDO = "[data-notices] .toast button:has-text('Undo')"
def page_free(page: Any, when: str) -> int:
    still(page)
    seen = page.evaluate(OVER)
    DRIVE.check(not seen["strange"], f"{when}, something lies over the web page: {seen['strange']}")
    return int(seen["height"])
@DRIVE.part(**kit.DESK)
def over_a_web_page(page: Any) -> None:
    page.evaluate("() => window.ordenApp.workspace.openWebsite()")
    page.wait_for_selector(".web")
    alone = page_free(page, "with nothing up")
    page.evaluate("() => (window.ordenApp.updates.ready = '9.9.9')")
    page.wait_for_selector("[data-notices] > .notice")
    DRIVE.check(page_free(page, "with the update notice up") == alone, "the update notice pushes the web page")
    page.evaluate("() => window.ordenApp.updates.dismiss()")
    page.evaluate("() => window.ordenApp.fullscreen.enter(window.ordenApp.workspace.panes)")
    DRIVE.wait_for(page, "window.ordenApp.fullscreen.on", "full screen")
    DRIVE.check(page_free(page, "in full screen") > alone, "the web page does not fill the screen")
    page.keyboard.press("Escape")
    DRIVE.wait_for(page, "!window.ordenApp.fullscreen.on", "Escape to give the screen back")
    DRIVE.check(page_free(page, "after full screen") == alone, "the web page did not get its place back")
@DRIVE.part(**kit.DESK)
def undo_keeps_last_words(page: Any) -> None:
    DRIVE.seed(page, "# Plan\n\nFirst\n", "# Other\n\nSecond\n")
    DRIVE.open_note(page, "Plan")
    sides(page, "tree")
    row = page.locator('.row[data-path$="/Plan.md"]').first
    row.wait_for()
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type(" last words")
    page.locator('.row[data-path$="/Other.md"]').first.focus()
    page.keyboard.press("ArrowDown")
    DRIVE.wait_for(page, "document.activeElement.matches('.row[data-path$=\"/Plan.md\"]')", "the arrow to reach the row")
    page.keyboard.press("Control+Shift+Enter")
    page.keyboard.press("Delete")
    page.locator(UNDO).click()
    row.wait_for()
    page.wait_for_selector(UNDO, state="detached")
    DRIVE.open_note(page, "Plan")
    text = page.locator(".cm-content").first.inner_text()
    DRIVE.check("last words" in text, f"a note deleted right after typing came back as {text!r}")
@DRIVE.part(bare=True)
def swiped_away(browser: Any) -> None:
    for name, agent, way in (("Android", kit.PHONE["user_agent"], (160, 4)), ("iPhone", IPHONE, (0, -120))):
        page = DRIVE.page(browser, **{**kit.PHONE, "user_agent": agent})
        DRIVE.open(page)
        DRIVE.seed(page, "# Groceries\n\nApples.\n")
        page.evaluate(
            "() => { const ws = window.ordenApp.workspace;"
            " return ws.remove(ws.notes.find((one) => one.name.startsWith('Groceries')).path, false) }"
        )
        page.wait_for_selector(UNDO)
        still(page)
        box = page.locator("[data-notices] .toast").bounding_box()
        x, y = box["x"] + 40, box["y"] + box["height"] / 2
        touch = page.context.new_cdp_session(page)
        for kind, part in (("touchStart", 0), ("touchMove", 0.3), ("touchMove", 0.7), ("touchMove", 1), ("touchEnd", 1)):
            points = [] if kind == "touchEnd" else [{"x": x + way[0] * part, "y": y + way[1] * part, "id": 1}]
            touch.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": points})
        try:
            page.wait_for_selector(UNDO, state="detached", timeout=1500)
        except Exception:  # noqa: BLE001
            DRIVE.wrong(f"a swipe on an {name} leaves the toast up")
@DRIVE.part(**kit.DESK)
def whats_new(page: Any) -> None:
    page.evaluate(
        "() => (window.ordenApp.updates.news = { version: '0.22.0', since: '0.21.0', bugs: 46, updates: 2,"
        " added: ['Settings opens as a tab', 'A themes button'] })"
    )
    sheet = page.get_by_role("dialog", name="What's new in Orden 0.22.0")
    sheet.wait_for()
    said = " ".join(sheet.inner_text().split())
    for words in ("46 bugs fixed", "2 things new", "2 updates since 0.21.0", "Settings opens as a tab"):
        DRIVE.check(words in said, f"what's new does not say {words!r}: {said!r}")
    sheet.get_by_role("button", name="Done").click()
    sheet.wait_for(state="detached")
@DRIVE.part(bare=True)
def nobody_is_asked_to_sign_in(browser: Any) -> None:
    pages = [DRIVE.page(browser, **options) for options in (kit.DESK, kit.PHONE)]
    for page in pages:
        DRIVE.open(page)
        sides(page, "tree")
    for page in pages:
        settled = "performance.now() > performance.getEntriesByName('orden: start')[0].startTime + 21000"
        DRIVE.wait_for(page, settled, "the session to settle")
        pushed = page.evaluate(PUSHED)
        DRIVE.check(not pushed, f"the app pushes an account: {pushed}")
raise SystemExit(DRIVE.play("notices stay out of the way, undo brings everything back and nothing nags"))
