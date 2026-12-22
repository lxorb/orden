import datetime
import json
from playwright.sync_api import Page
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong = DRIVE.say, DRIVE.wrong
DAY = datetime.date(2026, 12, 4)
START = datetime.datetime(2026, 12, 4, 8, 57)
EPOCH = datetime.datetime(1970, 1, 1, 1, 0)
HEARD = """
window.__rung = []
window.Notification = class {
  static permission = 'granted'
  static requestPermission() { return Promise.resolve('granted') }
  constructor(title, options) { window.__rung.push({ title, body: options?.body ?? '', at: Date.now() }) }
  close() {}
}
"""
ADD = """async ([title, day]) => {
  const { todos } = await window.ordenApp.tasks()
  for (let tries = 0; todos.openedFor === undefined && tries < 200; tries += 1) await new Promise((go) => setTimeout(go, 50))
  const made = await todos.add({ title, deadline: day })
  return made.ok
}"""
def ms(when: datetime.datetime) -> int:
    return int((when - EPOCH).total_seconds() * 1000)
def to(page: Page, when: datetime.datetime) -> None:
    now = page.evaluate("Date.now()")
    page.clock.fast_forward(max(0, ms(when) - now))
    page.wait_for_timeout(300)
def rung(page: Page) -> list[str]:
    return [one["title"] for one in page.evaluate("window.__rung")]
def main() -> int:
    with DRIVE.session() as browser:
        context = browser.new_context(viewport={"width": 1280, "height": 800}, timezone_id="Europe/Zurich")
        context.add_init_script(harness.BUILT_IN)
        context.add_init_script(HEARD)
        page = context.new_page()
        page.on("pageerror", lambda error: wrong(f"page error: {error}"))
        DRIVE.open(page)
        page.clock.install(time=ms(START) / 1000)
        page.clock.resume()
        page.evaluate("window.ordenApp.modes.set('remindBefore', 0)")
        for title, day in (("Water the plants", DAY), ("Call the bank", DAY + datetime.timedelta(days=1))):
            if not page.evaluate(ADD, [title, day.isoformat()]):
                wrong(f"the todo {title} was not added")
        say("two todos, one due today and one tomorrow")
        page.wait_for_timeout(1500)
        to(page, datetime.datetime(2026, 12, 4, 8, 59, 50))
        if rung(page):
            wrong(f"rang before nine: {rung(page)}")
        to(page, datetime.datetime(2026, 12, 4, 9, 0, 5))
        if rung(page) != ["Water the plants"]:
            wrong(f"at nine the todo due today rang {rung(page)}, not once")
        else:
            say("the todo due today rang at nine, the one due tomorrow did not")
        page.evaluate("window.ordenApp.modes.set('remindBefore', 15)")
        page.wait_for_timeout(1500)
        to(page, datetime.datetime(2026, 12, 5, 8, 44, 50))
        if rung(page) != ["Water the plants"]:
            wrong(f"rang before 8:45 on the next day: {rung(page)}")
        to(page, datetime.datetime(2026, 12, 5, 8, 45, 5))
        if rung(page) != ["Water the plants", "Call the bank"]:
            wrong(f"with 15 min set, the next day's todo did not ring at 8:45: {json.dumps(page.evaluate('window.__rung'))}")
        else:
            say("with 15 min set, the next day's todo rang at 8:45")
        context.close()
    return DRIVE.verdict("todo reminders ring at their time in the page")
raise SystemExit(main())
