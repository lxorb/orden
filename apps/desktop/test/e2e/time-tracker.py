import json
from typing import Any
import kit
import look_kit
from harness import AFTERNOON, Drive

DRIVE = Drive(__file__)
wait_for, waited = DRIVE.wait_for, DRIVE.waited
GATE = "try { localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time'])) } catch {}"
TIME = "window.ordenTime"
INK = "(one) => getComputedStyle(one).color"
PANEL, TAB = "[data-time-panel]", "[data-time-tab]"
SEED = """(count) => {
  const time = window.ordenTime
  const work = time.addActivity('Work', 'blue', null, 'briefcase').id
  time.addActivity('Rest', 'green', null, 'coffee')
  const M = 60000
  const end = Math.floor(Date.now() / M) * M - 20 * M
  for (let at = count; at > 0; at -= 1) time.addSpan({ start: end - at * 6 * M, end: end - (at - 1) * 6 * M, activity: work, source: 'manual' })
  return end
}"""
LANDED = f"""(() => {{
  const last = [...document.querySelectorAll('{PANEL} [data-time-block]')].at(-1)
  let pane = last?.parentElement
  while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement
  if (!pane) return null
  const box = pane.getBoundingClientRect()
  const at = last.getBoundingClientRect()
  return pane.scrollTop > 0 && at.bottom <= box.bottom + 1 && at.bottom >= (box.top + box.bottom) / 2 ? pane.scrollTop : null
}})()"""
def opened(browser: Any, count: int) -> tuple[Any, int]:
    page = DRIVE.page(browser, **kit.DESK, timezone_id=AFTERNOON)
    page.add_init_script(GATE)
    DRIVE.open(page)
    page.evaluate("async () => { window.ordenTime = await window.ordenApp.time() }")
    wait_for(page, f"{TIME}.ready", "the time records")
    end = page.evaluate(SEED, count)
    page.evaluate("() => window.ordenApp.workspace.showRight('time')")
    blocks(page, count, "the day in the panel")
    return page, end
def blocks(page: Any, count: int, what: str) -> None:
    wait_for(page, f"document.querySelectorAll('{PANEL} [data-time-block]').length === {count}", what)
def pick(page: Any, name: str) -> None:
    page.locator("[data-time-activities] [role=option]", has_text=name).click()
@DRIVE.part(bare=True)
def blocks_are_corrected_and_added_in_the_panel(browser: Any) -> None:
    page, _ = opened(browser, 2)
    page.locator(f"{PANEL} [data-time-block] .body").first.click()
    page.locator(f"{PANEL} [data-time-editor]").wait_for()
    page.locator(f"{PANEL} [data-time-block] [data-time-chip]").last.click()
    pick(page, "Rest")
    page.locator(f"{PANEL} [data-time-chip]", has_text="Rest").first.wait_for()
    page.locator(f"{PANEL} [data-time-add]").click()
    pick(page, "Work")
    blocks(page, 3, "a block added at the end of the day")
    page.locator(f"{PANEL} [data-time-block]").first.hover()
    page.locator(f"{PANEL} [data-time-block] .more").first.click()
    page.locator("[role=menu] [role=menuitem]", has_text="Delete").click()
    blocks(page, 2, "a block deleted from its menu")
    wait_for(page, f"document.activeElement.closest('{PANEL} [data-time-block]')", "the keyboard on the next block")
@DRIVE.part(bare=True)
def undo_takes_a_stop_back(browser: Any) -> None:
    page, _ = opened(browser, 1)
    page.evaluate(f"() => window.ordenApp.workspace.openUnsaved('time', {json.dumps(json.dumps({'view': 'day'}))}, 'Time tracker')")
    now = page.locator(f"{TAB} [data-time-now]")
    start = now.locator("[data-time-pick]", has_text="Start")
    ink = start.evaluate(INK)
    start.click()
    page.locator("[data-time-activities]").wait_for()
    look_kit.still(page)
    DRIVE.check(start.evaluate(INK) == ink, "the words of Start change colour while its menu is open")
    page.keyboard.press("Escape")
    page.locator("[data-time-activities]").wait_for(state="detached")
    page.evaluate(f"() => {{ {TIME}.start({TIME}.activities.find((one) => one.name === 'Work').id, Date.now() - 600000) }}")
    now.locator("[data-time-pick]", has_text="Work").wait_for()
    page.locator(f"{TAB} [data-time-block] [data-time-chip]").last.click()
    pick(page, "Rest")
    now.locator("[data-time-pick]", has_text="Rest").wait_for()
    now.locator("[aria-label='Stop timer']").click()
    now.locator("[data-time-pick]", has_text="Start").wait_for()
    for keys, reads in (("Control+z", "Rest"), ("Control+z", "Work"), ("Control+Shift+z", "Rest"), ("Control+Shift+z", "Start")):
        page.keyboard.press(keys)
        now.locator("[data-time-pick]", has_text=reads).wait_for()
@DRIVE.part(bare=True)
def the_day_opens_at_its_last_block_and_then_stays(browser: Any) -> None:
    page, end = opened(browser, 40)
    waited(page, LANDED, "the panel opened at its last block")
    held = page.evaluate(LANDED)
    page.evaluate(f"(end) => {TIME}.addSpan({{ start: end, end: end + 300000, activity: null, source: 'manual' }})", end)
    blocks(page, 41, "a block added later")
    DRIVE.settled(page)
    pane = f"(() => {{ let one = document.querySelector('{PANEL} [data-time-block]'); while (one.scrollTop === 0 && one !== document.body) one = one.parentElement; return one.scrollTop }})()"
    at = page.evaluate(pane)
    DRIVE.check(at == held, f"a block added later moved the day from {held} to {at}")
raise SystemExit(DRIVE.play("the time tracker corrects blocks in its panel, undoes a stop, and opens at the latest block"))
