import hashlib
import json
import time
import uuid

from playwright.sync_api import Browser, Page

import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
BUDGET = 900
wrong, wait_for = DRIVE.wrong, DRIVE.wait_for
ORIGIN = harness.worker_origin()
LAST_STEP = """(signedIn) => {
  if (sessionStorage.getItem('tour-drive')) return
  sessionStorage.setItem('tour-drive', 'yes')
  localStorage.setItem('orden:setup', JSON.stringify({ step: 'welcome', trail: ['welcome'], answers: {}, signedIn }))
}"""
OFF = """() => {
  const box = (one) => one && one.getBoundingClientRect()
  const spot = box(document.querySelector('.guide .spot:not([hidden])'))
  const card = box(document.querySelector('.guide .card'))
  const pointer = box(document.querySelector('.guide .pointer'))
  const [text, foot] = ['.text', '.foot'].map((one) => box(document.querySelector(`.guide .card ${one}`)))
  const toggle = box([...document.querySelectorAll('[data-side-toggle][aria-pressed="false"]')].find((one) => {
    const at = one.getBoundingClientRect()
    return spot && at.width && at.left >= spot.left - 1 && at.right <= spot.right + 1 && at.bottom <= spot.bottom + 1
  }))
  const off = {
    'the card leaves the window': Math.max(0, 16 - card.left, 16 - card.top, card.right - innerWidth + 16, card.bottom - innerHeight + 16),
    'the text and the buttons end apart': Math.abs(text.right - foot.right),
    'the padding differs from side to side': Math.abs(text.left - card.left - (card.right - text.right)),
    'the padding differs from top to bottom': Math.abs(text.top - card.top - (card.bottom - foot.bottom)),
  }
  if (pointer) {
    const beside = pointer.left >= spot.right || pointer.right <= spot.left
    const [from, size] = beside ? ['top', 'height'] : ['left', 'width']
    off['the pointer is off the middle'] = Math.abs(pointer[from] + pointer[size] / 2 - spot[from] - spot[size] / 2)
  }
  if (pointer && toggle)
    off['the frame is not around the button'] = Math.max(
      Math.abs(toggle.left - spot.left - 4),
      Math.abs(spot.right - toggle.right - 4),
      Math.abs(toggle.top - spot.top - 4),
      Math.abs(spot.bottom - toggle.bottom - 4),
    )
  return Object.entries(off).map(([what, by]) => [what, Math.round(by * 100) / 100])
}"""
STILL = """() => new Promise((done) => {
  let last = ''
  let same = 0
  const look = () => {
    const now = [...document.querySelectorAll('.guide .spot, .guide .card, .guide .pointer')]
      .map((one) => Object.values(one.getBoundingClientRect().toJSON()).join())
      .join('|')
    same = now === last ? same + 1 : 0
    last = now
    if (same > 12) done(true)
    else requestAnimationFrame(look)
  }
  look()
})"""
OPENED = "[data-new-here] [data-line=notes] .quarter.open"
KNOWN_TO_THE_ACCOUNT = """async () => {
  const authorization = `Bearer ${localStorage.getItem('orden:session')}`
  const answer = await fetch('/v1/settings', { headers: { authorization } })
  return (await answer.json()).settings?.tourSeen === true
}"""


def device(browser: Browser, token: str | None, **options) -> Page:
    page = DRIVE.page(browser, **{"viewport": {"width": 1280, "height": 800}, **options})
    if token:
        page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page.add_init_script(f"({LAST_STEP})({json.dumps(token is not None)})")
    page.set_default_timeout(30_000)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    DRIVE.ready(page, 60)
    if token:
        wait_for(page, "window.ordenApp.account.user", "the account")
    return page


def told(page: Page, words: str, name: str = "") -> None:
    page.locator(".guide [role=dialog]", has_text=words).wait_for()
    page.evaluate(STILL)
    for what, by in page.evaluate(OFF):
        if by > 0.5:
            wrong(f"{name or words}: {what}, by {by} px")
    if name:
        DRIVE.shot(page, name)


def say_so(page: Page, label: str) -> None:
    page.locator(".guide button", has_text=label).click()


def begin(page: Page) -> None:
    page.get_by_role("button", name="Show me around").click()


def none(page: Page, where: str) -> None:
    DRIVE.settled(page)
    if page.locator(".guide").count():
        wrong(f"the tour is on screen {where}")


def by_mouse(page: Page, name: str, small: bool = False) -> None:
    def shot(which: str) -> str:
        return f"{name}-{which}"

    begin(page)
    told(page, "a lot of note types", shot("1-kinds"))
    say_so(page, "Next")
    told(page, "To start off", shot("2-notes"))
    page.locator("[data-new-here] [data-quarter=notes]").hover()
    page.locator(OPENED).wait_for()
    told(page, "To start off", shot("3-new-note"))
    page.locator("[data-new-here] [data-kind=note]").click()
    told(page, "Why not write", shot("4-write"))
    if page.locator(".guide button", has_text="Done").is_enabled():
        wrong("Done can be pressed before a word is written")
    page.keyboard.type("A quiet morning, and the coffee is good.")
    told(page, "Why not write", shot("5-written"))
    say_so(page, "Done")
    told(page, "wanders in your mind", shot("6-why"))
    say_so(page, "Next")
    told(page, "find your notes right here", shot("7-left"))
    page.mouse.click(page.viewport_size["width"] / 2, 15)
    told(page, "find your notes right here")
    if not small:
        page.set_viewport_size({"width": 520, "height": 420})
        told(page, "find your notes right here", shot("7-shrunk"))
        page.set_viewport_size({"width": 1280, "height": 800})
        told(page, "find your notes right here")
    page.locator("[data-side-toggle=left]:visible").first.click()
    told(page, "This is where your notes will live.", shot("8-notes"))
    say_so(page, "Next")
    told(page, "one last thing", shot("9-right"))
    page.locator("[data-side-toggle=right]:visible").first.click()
    told(page, "no matter what space you're in", shot("10-tools"))
    say_so(page, "Next")
    told(page, "every week", shot("11-end"))
    say_so(page, "Done")
    page.locator(".guide").wait_for(state="detached")
    if not page.evaluate("() => window.ordenApp.workspace.notes.some((one) => one.name.startsWith('A quiet morning'))"):
        wrong("the note written in the tour is not in the list")


def by_keys(page: Page) -> None:
    begin(page)
    told(page, "a lot of note types", "keys-1-kinds")
    page.keyboard.press("Enter")
    told(page, "To start off")
    page.keyboard.press(f"{harness.MOD}+k")
    page.keyboard.press("b")
    told(page, "To start off")
    page.keyboard.press("Enter")
    page.locator(OPENED).wait_for()
    told(page, "To start off", "keys-2-new-note")
    page.keyboard.press("n")
    told(page, "Why not write")
    page.keyboard.type("Rain on the roof.")
    page.keyboard.press("Tab")
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    told(page, "wanders in your mind")
    page.keyboard.press("Enter")
    told(page, "find your notes right here")
    page.keyboard.press("Enter")
    told(page, "This is where your notes will live.")
    page.keyboard.press("Enter")
    told(page, "one last thing")
    page.keyboard.press("Enter")
    told(page, "no matter what space you're in")
    page.keyboard.press("Enter")
    told(page, "every week", "keys-3-end")
    page.keyboard.press("Enter")
    page.locator(".guide").wait_for(state="detached")
    if page.locator(".palette input").count():
        wrong("a shortcut pressed in the tour opened Search")


def left_midway(page: Page) -> None:
    begin(page)
    told(page, "a lot of note types", "narrow-1-kinds")
    say_so(page, "Next")
    told(page, "To start off", "narrow-2-notes")
    page.evaluate("() => window.ordenApp.workspace.close(window.ordenApp.workspace.activeTabId, false)")
    page.evaluate("() => window.ordenApp.settings.show('general')")
    page.locator("[role=region][aria-label=Settings]").wait_for()
    page.evaluate(STILL)
    if page.locator(".guide button", has_text="Skip").count() != 1:
        wrong("the tour lost its way out when what it points at was gone")
    page.keyboard.press("Escape")
    page.locator(".guide").wait_for(state="detached")


def another_session(worker: harness.Worker, email: str) -> str:
    token = uuid.uuid4().hex + uuid.uuid4().hex
    user = worker.query(f"select id from users where email = '{email}'")[0]["id"]
    worker.sql(harness.session_row(hashlib.sha256(token.encode()).hexdigest(), user, int(time.time() * 1000)))
    return token


def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session() as browser:
        worker.start()
        first = worker.account("tour@example.com")
        page = device(browser, first, color_scheme="light")
        by_mouse(page, "light")
        DRIVE.waited(page, KNOWN_TO_THE_ACCOUNT, "the account to know that the tour was seen")
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page, 60)
        none(page, "after a reload")
        page.context.close()

        page = device(browser, another_session(worker, "tour@example.com"))
        page.get_by_role("button", name="Continue").wait_for()
        DRIVE.shot(page, "second-device")
        page.get_by_role("button", name="Continue").click()
        page.locator(".setup").wait_for(state="detached")
        none(page, "on the second device of an account that has seen it")
        page.context.close()

        page = device(browser, worker.account("keys@example.com"), color_scheme="dark")
        by_keys(page)
        page.context.close()

        page = device(browser, None, color_scheme="dark")
        by_mouse(page, "dark")
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page, 60)
        none(page, "after a reload, signed out")
        page.context.close()

        page = device(browser, None, viewport={"width": 390, "height": 760})
        by_mouse(page, "narrow-walk", small=True)
        page.context.close()

        page = device(browser, None, viewport={"width": 480, "height": 640})
        left_midway(page)
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page, 60)
        none(page, "after it was left midway")
        page.context.close()

        page = device(browser, None)
        page.evaluate("() => localStorage.setItem('orden:setup', JSON.stringify('done'))")
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page, 60)
        none(page, "for someone who used Orden before it")
    return DRIVE.verdict("the tour is walked by mouse and keys, left midway, and shown once for each account")


raise SystemExit(main())
