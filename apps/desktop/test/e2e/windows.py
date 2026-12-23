import random
from playwright.sync_api import Browser, Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, beside, holds, once, put_in

DRIVE = Drive(__file__)
OPS = 30
CLEAN = f"!{WS}.active.note.dirty"
WAITING = "[role=status][aria-label='Waiting for another window']"
LOCKS = {
    "hang": "LockManager.prototype.request = function () { return new Promise(() => {}) }",
    "reject": "LockManager.prototype.request = function () { return Promise.reject(new DOMException('no', 'SecurityError')) }",
    "throw": "LockManager.prototype.request = function () { throw new DOMException('no', 'SecurityError') }",
}
HOLD = """
(path) => new Promise((held) => {
  const kept = new Promise((go) => { window.letGo = go })
  navigator.locks.request(`orden:file:${path}`, () => { held(); return kept }).catch(() => undefined)
})
"""
BUSY = """
const ask = LockManager.prototype.request
let once = false
LockManager.prototype.request = function (name, ...rest) {
  const answer = ask.call(this, name, ...rest)
  if (!once && String(name).startsWith('orden:probe:')) {
    once = true
    const until = Date.now() + 2300
    while (Date.now() < until);
  }
  return answer
}
"""
def first(browser: Browser, *notes: str, script: str = "") -> Page:
    page = DRIVE.page(browser, **DESK)
    if script:
        page.context.add_init_script(script)
    DRIVE.open(page)
    if notes:
        DRIVE.seed(page, *notes)
    return page
def at(page: Page, name: str) -> str:
    return page.evaluate(
        "(name) => window.ordenApp.workspace.files.find((one) => one.name === `${name}.md`).path", name
    )
def same(a: Page, b: Page) -> None:
    for page in (a, b):
        DRIVE.wait_for(page, CLEAN, "every word written")
    said = [page.evaluate(f"() => {WS}.active.note.latest") for page in (a, b)]
    DRIVE.check(said[0] == said[1], f"the two windows hold different words: {said}")
def insert(page: Page, words: str, end: bool) -> None:
    page.evaluate(
        "([words, end]) => { const { live } = window.ordenApp.workspace.active.note;"
        " const at = end ? live.text.length : 0; live.edit([{ from: at, to: at, insert: words }]) }",
        [words, end],
    )
@DRIVE.part(bare=True)
def each_hears_the_other(browser: Browser) -> None:
    a = first(browser, "# Both\r\n\r\nfirst para\r\n\r\nsecond para\r\n")
    DRIVE.open_note(a, "Both")
    path = at(a, "Both")
    b = beside(DRIVE, a, "Both")
    c = beside(DRIVE, a)
    put_in(b, "FROM-B ")
    holds(DRIVE, a, "FROM-B", "A to hear B")
    DRIVE.check(a.evaluate(f"() => {CLEAN}"), "a note that only heard is dirty")
    put_in(a, "FROM-A ")
    holds(DRIVE, b, "FROM-A", "B to hear A")
    insert(a, "TOP-A ", False)
    insert(b, "END-B ", True)
    once(DRIVE, c, path, ["FROM-A", "FROM-B", "TOP-A", "END-B", "first para", "second para"])
    holds(DRIVE, a, "END-B", "A to hear what B wrote at the same moment")
    holds(DRIVE, b, "TOP-A", "B to hear what A wrote at the same moment")
    same(a, b)
    DRIVE.seed(a, "# Fresh\n\nx\n")
    DRIVE.wait_for(b, f"{WS}.files.some((one) => one.name === 'Fresh.md')", "a note made in A in B's list")
    a.evaluate(f"async () => {WS}.addSpace('Second')")
    DRIVE.wait_for(b, f"{WS}.spaces.some((one) => one.name === 'Second')", "a space made in A offered in B")
    insert(b, "LATE-B ", False)
    a.evaluate(f"async (path) => {WS}.remove(path, false)", path)
    DRIVE.wait_for(b, f"!{WS}.files.some((one) => one.name === 'Both.md')", "a note deleted in A gone from B's list")
    DRIVE.wait_for(b, f"{WS}.tabs.some((one) => one.note.latest.includes('LATE-B'))", "the words B had not written yet")
    b.evaluate(f"async () => {{ await {WS}.writesSettled(); await {WS}.loadTree() }}")
    DRIVE.check(
        not b.evaluate(f"() => {WS}.files.some((one) => one.name === 'Both.md')"), "a note deleted in A came back when B typed"
    )
@DRIVE.part(bare=True)
def a_link_is_rewritten_in_turn(browser: Browser) -> None:
    a = first(browser, "# Hub\n\nsee [[Target]] here\n", "# Target\n\nx\n")
    DRIVE.open_note(a, "Hub")
    hub, target = at(a, "Hub"), at(a, "Target")
    b, c = beside(DRIVE, a), beside(DRIVE, a)
    c.evaluate(HOLD, hub)
    put_in(a, "WORDS-IN-A ")
    b.evaluate(f"([from, to]) => {{ window.renaming = {WS}.rename(from, to) }}", [target, "Renamed.md"])
    a.locator(WAITING).first.wait_for()
    DRIVE.check(
        "WORDS-IN-A" not in c.evaluate(f"(path) => {WS}.noteText(path)", hub), "a window wrote a file while another held it"
    )
    c.evaluate("() => window.letGo()")
    holds(DRIVE, a, "[[Renamed]]", "the open note to show the link rewritten in the other window")
    DRIVE.wait_for(a, CLEAN, "its words written")
    once(DRIVE, c, hub, ["[[Renamed]]", "WORDS-IN-A"])
@DRIVE.part(bare=True)
def a_window_stuck_on_a_file(browser: Browser) -> None:
    a = first(browser, "# Both\n\nbase line\n")
    DRIVE.open_note(a, "Both")
    path = at(a, "Both")
    b = beside(DRIVE, a, "Both")
    c = beside(DRIVE, a)
    a.evaluate(HOLD, path)
    put_in(b, "FROM-B ")
    b.locator(WAITING).first.wait_for()
    put_in(b, "MORE ")
    holds(DRIVE, b, "FROM-B MORE", "a window that waits to go on taking words")
    once(DRIVE, c, path, ["FROM-B MORE"], 40)
    b.locator(WAITING).first.wait_for(state="detached")
    put_in(a, "FROM-A ")
    holds(DRIVE, b, "FROM-A", "B to hear the window that was stuck")
    put_in(b, "LAST ")
    holds(DRIVE, a, "LAST", "the window that was stuck to hear B")
    same(a, b)
    once(DRIVE, c, path, ["FROM-A", "FROM-B", "MORE", "LAST", "base line"])
@DRIVE.part(bare=True)
def without_working_locks(browser: Browser) -> None:
    for how, script in LOCKS.items():
        a = first(browser, "# Both\n\nbase line\n", script=script)
        DRIVE.open_note(a, "Both")
        b = beside(DRIVE, a, "Both")
        put_in(a, "FROM-A ")
        holds(DRIVE, b, "FROM-A", f"B to hear A where locks {how}")
        put_in(b, "FROM-B ")
        holds(DRIVE, a, "FROM-B", f"A to hear B where locks {how}")
        a.context.close()
@DRIVE.part(bare=True)
def a_busy_launch_takes_its_own_place(browser: Browser) -> None:
    a = first(browser)
    a.context.add_init_script(BUSY)
    b = beside(DRIVE, a)
    slot = f"() => {WS}.windowSlot"
    DRIVE.check(a.evaluate(slot) != b.evaluate(slot), "two windows keep one session")
@DRIVE.part(bare=True)
def any_order_loses_nothing(browser: Browser) -> None:
    dice = random.Random(4)
    pages = [first(browser, "# Fz\n\nstart line\n")]
    DRIVE.open_note(pages[0], "Fz")
    path = at(pages[0], "Fz")
    pages.append(beside(DRIVE, pages[0], "Fz"))
    typed: list[str] = []
    for step in range(OPS):
        page, roll = dice.choice(pages), dice.random()
        if roll < 0.72:
            typed.append(f"T{step:03d}x")
            insert(page, f"\n{typed[-1]}\n", dice.random() < 0.5)
            page.evaluate("(ms) => new Promise((go) => setTimeout(go, ms))", dice.choice([0, 20, 120, 500, 900]))
            continue
        if roll < 0.92:
            pages.remove(page)
            if roll < 0.84:
                page.evaluate(
                    f"() => {{ const ws = {WS}; ws.persist(); ws.persist = () => true;"
                    " ws.saving.hurry = () => {} }"
                )
            page.close()
            page = beside(DRIVE, pages[0])
            pages.append(page)
        else:
            page.reload()
            DRIVE.ready(page)
        DRIVE.wait_for(page, f"{WS}.restored", "the window to launch")
        DRIVE.open_note(page, "Fz")
    for page in pages:
        page.evaluate(f"() => {WS}.writesSettled()")
    once(DRIVE, pages[0], path, typed, 30)
raise SystemExit(DRIVE.play("two windows on one space: every word once, on the disk and in both"))
