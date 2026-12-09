import json
import time
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
WS = "window.ordenApp.workspace"
HANG = """(path) => { import('/src/lib/platform/src/api.ts').then(({ oneWriteAt }) => void oneWriteAt(path, () => new Promise(() => undefined))) }"""
DISK = "(p) => import('/src/lib/platform/src/api.ts').then(({ readText }) => readText(p))"
WAITING = "()=>!!document.querySelector('[role=status][aria-label=\"Waiting for another window\"]')"
def type_in(page: Page, words: str) -> None:
    page.bring_to_front()
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type(words, delay=2)
def on_disk(page: Page, path: str) -> str:
    return page.evaluate(DISK, path) or ""
def drive(browser: Browser) -> None:
    ctx = DRIVE.context(browser, viewport={"width": 1200, "height": 800})
    a = ctx.new_page()
    a.on("pageerror", lambda error: wrong(f"page error in A: {error}"))
    DRIVE.open(a)
    path = f"{a.evaluate(f'()=>{WS}.activeSpace.root')}/Both.md"
    DRIVE.seed(a, "# Both\n\nbase line\n")
    DRIVE.open_note(a, "Both")
    b = ctx.new_page()
    b.on("pageerror", lambda error: wrong(f"page error in B: {error}"))
    b.goto(a.url)
    DRIVE.ready(b)
    wait_for(b, f"()=>{WS}.files.some(f=>f.name.startsWith('Both'))", "the list")
    DRIVE.open_note(b, "Both")
    a.evaluate(HANG, path)
    a.wait_for_timeout(300)
    type_in(b, "FROM-B ")
    DRIVE.waited(b, WAITING, "B shows it waits for A", patience=20)
    b.wait_for_timeout(20_000)
    if "FROM-B" in on_disk(b, path):
        wrong("B wrote while A, alive, held the file")
    type_in(b, "MORE ")
    if "MORE" not in b.evaluate(f"()=>{WS}.active.note.latest"):
        wrong("B froze while it waited")
    say("B waits for A while A is alive, and still takes words")
    cdp = ctx.new_cdp_session(a)
    cdp.send("Debugger.enable")
    cdp.send("Debugger.pause")
    began = time.time()
    wait_for(b, f"async ()=>((await ({DISK})({json.dumps(path)})) ?? '').includes('FROM-B MORE')", "B saves past a stuck A", patience=60)
    say(f"B saved {time.time() - began:.0f}s after A got stuck")
    DRIVE.waited(b, f"()=>!({WAITING})()", "B stops showing it waits")
    cdp.send("Debugger.resume")
    cdp.send("Debugger.disable")
    type_in(a, "FROM-A ")
    wait_for(a, f"()=>{WS}.active.note.latest.includes('FROM-B MORE')", "A takes in what B saved while it was stuck", patience=30)
    wait_for(b, f"()=>{WS}.active.note.latest.includes('FROM-A')", "B hears A", patience=30)
    type_in(b, "LAST ")
    wait_for(a, f"()=>{WS}.active.note.latest.includes('LAST')", "A hears B again", patience=30)
    wait_for(a, f"()=>!{WS}.active.note.dirty", "A clean")
    wait_for(b, f"()=>!{WS}.active.note.dirty", "B clean")
    disk = on_disk(b, path)
    for token in ("FROM-A", "FROM-B", "MORE", "LAST", "base line"):
        if disk.count(token) != 1:
            wrong(f"{token} is on the disk {disk.count(token)} times: {disk!r}")
    say(f"on the disk: {disk!r}")
    ctx.close()
raise SystemExit(DRIVE.run(drive))
