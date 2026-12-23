from playwright.sync_api import Browser, Page
from harness import Drive, Worker, worker_origin
from kit import DESK
from tabs_kit import WS, holds, put_in

DRIVE = Drive(__file__, served=False)
EMAIL, SPACE = "windows@example.com", "Two"
ENGINE = "!!window.ordenApp.sync.engine?.engine"
def window(page: Page, note: str) -> Page:
    page.goto(worker_origin(), wait_until="domcontentloaded")
    DRIVE.wait_for(
        page, f"window.ordenApp?.workspace.spaces.some((one) => one.name === '{SPACE}')", "the account's space", 60
    )
    page.evaluate(f"async () => {WS}.showSpace({WS}.spaces.find((one) => one.name === '{SPACE}').id)")
    DRIVE.wait_for(page, f"{WS}.files.some((one) => one.path === '{note}')", "the account's note", 60)
    page.evaluate(f"async (path) => {WS}.openEntry(path)", note)
    holds(DRIVE, page, "base line", "the note's words", 60)
    return page
@DRIVE.part(bare=True)
def one_engine_for_all(browser: Browser) -> None:
    worker = Worker(DRIVE)
    worker.start()
    token = worker.account(EMAIL)
    worker.sql(f"update users set sync_version = 2 where email = '{EMAIL}'")
    space = worker.request("/v1/spaces", token=token, body={"name": SPACE})["space"]["id"]
    note = worker.request(f"/v1/spaces/{space}/notes", token=token, body={"path": "both.md", "content": "# Both\n\nbase line\n"})["note"]["id"]
    a = worker.page(browser, token, **DESK)
    window(a, f"/{SPACE}/both.md")
    DRIVE.wait_for(a, ENGINE, "the engine in the first window")
    b = window(a.context.new_page(), f"/{SPACE}/both.md")
    DRIVE.wait_for(b, "window.ordenApp.sync.status !== 'off'", "the second window to say it syncs")
    DRIVE.check(not b.evaluate(f"() => {ENGINE}"), "the second window runs an engine as well")
    def reached(page: Page, *words: str) -> None:
        said = ""
        for _ in range(240):
            said = worker.request(f"/v1/notes/{note}", token=token).get("content", "")
            if all(said.count(one) == 1 for one in words):
                return
            DRIVE.settled(page)
            page.evaluate("() => new Promise((go) => setTimeout(go, 250))")
        DRIVE.wrong(f"{words} are not on the account once each: {said!r}")
    put_in(b, "FROM-B ")
    reached(b, "FROM-B")
    holds(DRIVE, a, "FROM-B", "the first window to hear the second")
    put_in(a, "FROM-A ")
    reached(a, "FROM-A", "FROM-B")
    holds(DRIVE, b, "FROM-A", "the second window to hear the first")
    b.evaluate(f"async () => {WS}.noteFrom('# Fresh one\\n\\nx\\n', '/{SPACE}')")
    listed = "[...window.ordenApp.sync.engine.engine.core.spaces.values()].flatMap((one) => [...one.entries.values()])"
    made = f"{listed}.filter((one) => one.name.startsWith('Fresh') && !one.deleted && one.seq !== null).length"
    DRIVE.wait_for(a, f"{made} > 0", "a note made in the second window on the account", 60)
    with a.expect_event("close"):
        a.close(run_before_unload=True)
    DRIVE.wait_for(b, ENGINE, "the engine handed to the window left", 60)
    put_in(b, "AFTER-HANDOVER ")
    reached(b, "FROM-A", "FROM-B", "AFTER-HANDOVER")
    DRIVE.wait_for(b, f"{made} === 1", "the note made in the second window once on the account", 60)
    c = window(b.context.new_page(), f"/{SPACE}/both.md")
    c.evaluate("() => window.ordenApp.account.signOut()")
    DRIVE.wait_for(b, f"!window.ordenApp.account.me && !({ENGINE})", "every window signed out with one", 60)
raise SystemExit(DRIVE.play("two windows, one engine: both reach the account, and it is handed on"))
