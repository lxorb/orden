import json
from typing import Any
import harness
import kit
from harness import Drive
from tree_kit import STILL

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
EMAIL = "tour@example.com"
LAST_STEP = """(signedIn) => {
  if (sessionStorage.getItem('tour-drive')) return
  sessionStorage.setItem('tour-drive', 'yes')
  localStorage.setItem('orden:setup', JSON.stringify({ step: 'welcome', trail: ['welcome'], answers: {}, signedIn }))
}"""
SEEN = """async () => {
  const headers = { authorization: `Bearer ${localStorage.getItem('orden:session')}` }
  return (await (await fetch('/v1/settings', { headers })).json()).settings?.tourSeen === true
}"""
FITS = """(() => {
  const card = document.querySelector('.guide .card')?.getBoundingClientRect()
  return card && card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight
})()"""
NEW = "[data-new-here]"
def device(browser: Any, token: str = "", **options: Any) -> Any:
    page = DRIVE.page(browser, **{**kit.DESK, **options})
    if token:
        page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page.add_init_script(f"({LAST_STEP})({json.dumps(bool(token))})")
    DRIVE.open(page, origin=WORKER.origin)
    return page
def told(page: Any, words: str) -> None:
    page.locator(".guide [role=dialog]", has_text=words).wait_for()
    DRIVE.wait_for(page, STILL, f"the tour to stand at {words!r}")
    DRIVE.waited(page, FITS, f"the whole card of {words!r} on screen", 5)
def press(page: Any, label: str) -> None:
    page.locator(".guide button", has_text=label).click()
def again(page: Any, when: str) -> None:
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.settled(page)
    DRIVE.check(not page.locator(".guide").count(), f"the tour came again {when}")
def walked(page: Any) -> None:
    page.get_by_role("button", name="Show me around").click()
    told(page, "a lot of note types")
    press(page, "Next")
    told(page, "To start off")
    page.locator(f"{NEW} [data-quarter=notes]").hover()
    page.locator(f"{NEW} [data-line=notes] .quarter.open").wait_for()
    told(page, "To start off")
    page.locator(f"{NEW} [data-kind=note]").click()
    told(page, "Why not write")
    DRIVE.check(page.locator(".guide button", has_text="Done").is_disabled(), "Done can be pressed before a word is written")
    page.keyboard.type("A quiet morning, and the coffee is good.")
    press(page, "Done")
    told(page, "wanders in your mind")
    press(page, "Next")
    told(page, "find your notes right here")
    page.locator("[data-side-toggle=left]:visible").first.click()
    told(page, "This is where your notes will live.")
    press(page, "Next")
    told(page, "one last thing")
    page.locator("[data-side-toggle=right]:visible").first.click()
    told(page, "no matter what space you're in")
    press(page, "Next")
    told(page, "every week")
    press(page, "Done")
    page.locator(".guide").wait_for(state="detached")
    DRIVE.wait_for(page, "window.ordenApp.workspace.notes.some((one) => one.name.startsWith('A quiet morning'))", "the note written on the way")
@DRIVE.part(bare=True)
def mouse(browser) -> None:
    page = device(browser, WORKER.account(EMAIL))
    walked(page)
    DRIVE.waited(page, SEEN, "the account to know that the tour was seen")
    again(page, "after a reload")
    user = WORKER.query(f"select id from users where email = '{EMAIL}'")[0]["id"]
    second = device(browser, WORKER.session(user))
    second.get_by_role("button", name="Continue").click()
    second.locator(".setup").wait_for(state="detached")
    DRIVE.check(not second.locator(".guide").count(), "the tour came again on the account's second device")
@DRIVE.part(bare=True)
def narrow(browser) -> None:
    page = device(browser, viewport={"width": 390, "height": 760})
    walked(page)
    again(page, "for someone signed out")
@DRIVE.part(bare=True)
def keys(browser) -> None:
    page = device(browser)
    page.get_by_role("button", name="Show me around").click()
    told(page, "a lot of note types")
    page.keyboard.press("Enter")
    told(page, "To start off")
    page.keyboard.press(f"{harness.MOD}+k")
    page.keyboard.press("Enter")
    page.locator(f"{NEW} [data-line=notes] .quarter.open").wait_for()
    page.keyboard.press("n")
    told(page, "Why not write")
    page.keyboard.type("Rain on the roof.")
    for key in ("Tab", "Tab", "Enter"):
        page.keyboard.press(key)
    for words in ("wanders in your mind", "find your notes", "This is where", "one last thing", "no matter what space", "every week"):
        told(page, words)
        page.keyboard.press("Enter")
    page.locator(".guide").wait_for(state="detached")
    DRIVE.check(not page.locator(".palette input").count(), "a shortcut pressed in the tour opened search")
@DRIVE.part(bare=True)
def midway(browser) -> None:
    page = device(browser)
    page.get_by_role("button", name="Show me around").click()
    press(page, "Next")
    told(page, "To start off")
    page.evaluate("() => window.ordenApp.workspace.close(window.ordenApp.workspace.activeTabId, false)")
    page.locator(".guide button", has_text="Skip").wait_for()
    page.keyboard.press("Escape")
    page.locator(".guide").wait_for(state="detached")
    again(page, "after it was left midway")
raise SystemExit(DRIVE.play("the tour is walked by mouse and keys, left midway, and shown once for each account", start=WORKER.start))
