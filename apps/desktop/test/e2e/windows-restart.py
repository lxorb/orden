import json
from collections.abc import Callable
from contextlib import suppress
from playwright.sync_api import Browser, BrowserContext, Error, Page
from harness import Drive, harmless
from kit import DESK
from tabs_kit import WS, beside, draft, holds, once, opened, put_in

DRIVE = Drive(__file__)
FULL = """
const put = Storage.prototype.setItem
Storage.prototype.setItem = function (key, value) {
  if (String(key).startsWith('orden:workspace')) throw new DOMException('full', 'QuotaExceededError')
  return put.call(this, key, value)
}
"""
HERE, AWAY = "ONLY-IN-THE-SESSION", "WORDS-IN-A-SET-OUT-OF-SIGHT"
CUT = """
(() => {
  const armed = sessionStorage.getItem('launch-close')
  if (!armed) return
  sessionStorage.removeItem('launch-close')
  const go = (ws) => {
    ws.persist()
    ws.persist = () => true
    sessionStorage.setItem('launch-closed', '1')
    location.reload()
  }
  const every = setInterval(() => {
    const ws = window.ordenApp?.workspace
    if (!ws) return
    const building = ws.restored && ws.setsWritten() !== ws.setsRead
    if (armed === 'writes its session') {
      ws.persist()
      const session = localStorage.getItem('orden:workspace') ?? ''
      const named = (session.match(/"path":null,"name":"[^"]*",("doc":"[^"]+",)?"dirty":true/g) ?? []).length
      if (named !== 2) sessionStorage.setItem('launch-lost', String(named))
      if (building && ws.tabs.length > 2) clearInterval(every)
    } else if (armed === 'closed with its list up' ? ws.tree && !ws.tabs.length
      : building && !ws.tabs.some((tab) => tab.note.text.includes('AWAY'))) {
      clearInterval(every)
      go(ws)
    }
  }, 0)
})()
""".replace("AWAY", AWAY)
def launch(context: BrowserContext) -> Page:
    page = context.new_page()
    page.on("pageerror", lambda error: None if harmless(error) else DRIVE.wrong(f"a page error: {error}"))
    DRIVE.open(page)
    return page
def close(*pages: Page) -> None:
    for page in pages:
        with page.expect_event("close"):
            page.close(run_before_unload=True)
def crash(page: Page) -> None:
    with page.expect_event("crash"), suppress(Error):
        page.goto("chrome://crash", timeout=5000)
    page.close()
def held(page: Page, words: str, what: str) -> None:
    many = f"{WS}.tabs.filter((one) => one.note.text.includes({json.dumps(words)})).length === 1"
    DRIVE.wait_for(page, many, f"{words} in one tab {what}")
@DRIVE.part(bare=True)
def the_drafts_of_every_window(browser: Browser) -> None:
    context = DRIVE.context(browser, **DESK)
    a = launch(context)
    draft(DRIVE, a, "ONLY-IN-A")
    b = beside(DRIVE, a)
    DRIVE.check(b.evaluate(f"() => {WS}.tabs.length") == 0, "a new window opened with copies of the first one's tabs")
    space = b.evaluate(f"() => {WS}.activeSpaceId")
    b.evaluate(
        f"async () => {{ await {WS}.addSpace('Other'); await {WS}.showSpace({WS}.spaces.find((one) => one.name === 'Other').id) }}"
    )
    draft(DRIVE, b, "OUT-OF-SIGHT")
    b.evaluate(f"async (id) => {WS}.showSpace(id)", space)
    draft(DRIVE, b, "ONLY-IN-B")
    b.evaluate(f"() => {WS}.persist()")
    b.reload()
    DRIVE.ready(b)
    held(b, "ONLY-IN-B", "after a reload")
    close(a, b)
    c = launch(context)
    for words in ("ONLY-IN-A", "ONLY-IN-B", "OUT-OF-SIGHT"):
        held(c, words, "at the next launch")
    c.reload()
    DRIVE.ready(c)
    for words in ("ONLY-IN-A", "ONLY-IN-B", "OUT-OF-SIGHT"):
        held(c, words, "after that launch was reloaded")
@DRIVE.part(bare=True)
def with_no_room_to_write_it_down(browser: Browser) -> None:
    context = DRIVE.context(browser, **DESK)
    a = launch(context)
    b = beside(DRIVE, a)
    draft(DRIVE, b, "WORDS-WITH-NO-ROOM")
    b.evaluate(f"() => {WS}.persist()")
    close(a, b)
    c = context.new_page()
    c.add_init_script(FULL)
    DRIVE.open(c)
    held(c, "WORDS-WITH-NO-ROOM", "where the storage is full")
    close(c)
    held(launch(context), "WORDS-WITH-NO-ROOM", "once there is room again")
@DRIVE.part(bare=True)
def closed_beside_one_that_stays(browser: Browser) -> None:
    context = DRIVE.context(browser, **DESK)
    a = launch(context)
    opened(DRIVE, a, "Both")
    path = a.evaluate(f"() => {WS}.active.path")
    reloads, crashes, b = beside(DRIVE, a), beside(DRIVE, a), beside(DRIVE, a, "Both")
    draft(DRIVE, reloads, "ITS-OWN")
    draft(DRIVE, crashes, "OF-A-CRASH")
    crashes.evaluate(f"async () => {{ {WS}.persist(); await {WS}.persisted }}")
    crash(crashes)
    put_in(a, "MINE-IN-A ")
    put_in(b, "OF-THE-SAME-FILE ")
    b.evaluate(f"() => {{ {WS}.saving.hurry = () => {{}} }}")
    draft(DRIVE, b, "ONLY-IN-B")
    reloads.route("**/*.js", lambda _: None)
    reloads.reload(wait_until="commit")
    close(b)
    held(a, "ONLY-IN-B", "of the window that stays")
    for words in ("ITS-OWN", "OF-A-CRASH"):
        DRIVE.check(not a.evaluate(f"(words) => {WS}.tabs.some((one) => one.note.text.includes(words))", words), f"{words} taken from a window that may come back")
    reloads.unroute("**/*.js")
    DRIVE.ready(reloads)
    for words in ("ITS-OWN", "OF-A-CRASH"):
        held(reloads, words, "after a reload that another window's close fell into")
    once(DRIVE, a, path, ["MINE-IN-A", "OF-THE-SAME-FILE", "Words about Both"])
    close(reloads)
    for words in ("ITS-OWN", "OF-A-CRASH"):
        held(a, words, "of the window that stays, once that one is closed too")
def old_words(browser: Browser, gone: bool) -> None:
    context = DRIVE.context(browser, **DESK)
    a = launch(context)
    opened(DRIVE, a, "Both")
    path = a.evaluate(f"() => {WS}.active.path")
    b = beside(DRIVE, a, "Both")
    put_in(a, "OLD-FROM-A ")
    a.evaluate(
        f"() => {{ const ws = {WS}; ws.persist(); ws.persist = () => true; ws.saving.hurry = () => {{}} }}"
    )
    crash(a)
    if gone:
        b.evaluate(f"async (path) => {WS}.remove(path)", path)
    else:
        put_in(b, "NEWER-IN-B ")
        DRIVE.wait_for(b, f"!{WS}.active.note.dirty", "B's words written")
    c = launch(context)
    DRIVE.wait_for(
        c, f"{WS}.tabs.some((one) => one.note.text.includes('OLD-FROM-A'))", "the words of the window that went"
    )
    if gone:
        c.evaluate(f"async () => {{ await {WS}.writesSettled(); await {WS}.loadTree() }}")
        DRIVE.check(
            not c.evaluate(f"(path) => {WS}.files.some((one) => one.path === path)", path), "a file deleted came back with old words"
        )
        DRIVE.check(
            c.evaluate(f"() => {WS}.tabs.find((one) => one.note.text.includes('OLD-FROM-A')).path") is None, "old words sit on a file that is gone"
        )
    else:
        holds(DRIVE, b, "OLD-FROM-A", "the other window to hear the old words")
        once(DRIVE, beside(DRIVE, c), path, ["OLD-FROM-A", "NEWER-IN-B", "Words about Both"])
@DRIVE.part(bare=True)
def old_words_and_a_newer_file(browser: Browser) -> None:
    old_words(browser, False)
@DRIVE.part(bare=True)
def old_words_and_a_deleted_file(browser: Browser) -> None:
    old_words(browser, True)
def through_reloads(page: Page, ask: Callable[[], object]) -> None:
    for _ in range(100):
        try:
            ask()
            return
        except Error as error:
            if "destroyed" not in str(error) and "navigat" not in str(error):
                raise
    raise SystemExit("the page never came back from its reload")
@DRIVE.part(bare=True)
def a_launch_cut_short(browser: Browser) -> None:
    context = DRIVE.context(browser, **DESK)
    context.add_init_script(CUT)
    page = launch(context)
    home = page.evaluate(f"() => {WS}.activeSpaceId")
    draft(DRIVE, page, HERE)
    page.evaluate(
        f"async () => {{ await {WS}.addSpace('Other'); await {WS}.showSpace({WS}.spaces.find((one) => one.name === 'Other').id) }}"
    )
    DRIVE.seed(page, *(f"# S{at}\n\nwords {at}\n" for at in range(10)))
    for at in range(10):
        DRIVE.open_note(page, f"S{at}")
        page.evaluate(f"() => {WS}.keep({WS}.activeTabId)")
    draft(DRIVE, page, AWAY)
    page.evaluate(f"async (id) => {WS}.showSpace(id)", home)
    tabs = page.evaluate(f"() => {WS}.tabs.length")
    for how in ("writes its session", "closed with its list up", "closed as its spaces open"):
        page.evaluate(f"() => {WS}.persist()")
        page.evaluate("(how) => sessionStorage.setItem('launch-close', how)", how)
        page.reload(wait_until="commit")
        if how != "writes its session":
            through_reloads(
                page, lambda: DRIVE.wait_for(page, "sessionStorage.getItem('launch-closed') === '1'", f"a launch {how}")
            )
            through_reloads(page, lambda: page.evaluate("() => sessionStorage.removeItem('launch-closed')"))
        through_reloads(page, lambda: DRIVE.ready(page))
        for words in (HERE, AWAY):
            held(page, words, f"after a launch {how}")
        lost = page.evaluate("() => sessionStorage.getItem('launch-lost')")
        DRIVE.check(lost is None, f"a session written during the launch names {lost} of the two drafts")
        DRIVE.waited(page, f"{WS}.tabs.length === {tabs}", f"{tabs} tabs after a launch {how}", 10)
raise SystemExit(DRIVE.play("words no file has yet are there at the next launch, once"))
