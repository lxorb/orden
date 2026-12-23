import json
import canvas_kit as ck
import harness
import kit
from harness import Drive

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
SPACE = "Drawings"
BLANK = '{\n\t"nodes": [],\n\t"edges": []\n}\n'
CROSSING = 60
OPENED = """async (name) => {
  const ws = window.ordenApp.workspace
  const space = ws.spaces.find((one) => one.name === 'Drawings')
  if (!space) return false
  if (ws.activeSpaceId !== space.id) await ws.showSpace(space.id)
  const file = ws.files.find((one) => one.name === name)
  if (file) await ws.openEntry(file.path, { activate: true })
  return !!file
}"""
OTHERS = "Object.values(window.ordenApp.rooms.present).some((count) => count > 0)"
DOC = "window.ordenApp.workspace.active.doc"
SHEETS = """(() => {
  const sheets = [...document.querySelectorAll('.pages .sheet')].filter((one) => one.getClientRects().length)
  return sheets.length > 0 && sheets.every((one) => one.querySelector('canvas.there')) && sheets.length
})()"""
def account(who: str, version: int) -> tuple[str, str]:
    email = f"{who}-{version}@example.com"
    token = WORKER.account(email)
    WORKER.sql(f"update users set sync_version = {version} where email = '{email}'")
    return token, WORKER.request("/v1/spaces", token, {"name": SPACE})["space"]["id"]
def link(token: str, space: str, note: str) -> str:
    WORKER.request(f"/v1/spaces/{space}/share/link?item={note}", token, {"role": "write", "mode": "open"}, "PUT")
    shared = WORKER.request(f"/v1/spaces/{space}/share?item={note}", token)
    return f"{WORKER.origin}/join/{shared['link']['url'].rsplit('/', 1)[-1]}"
def opened(page, name: str, kind: str) -> None:
    DRIVE.wait_for(page, f"async () => ({OPENED})('{name}')", f"{name} in the space", CROSSING)
    ck.ready(DRIVE, page, kind)
def joined(browser, address: str, kind: str, token: str = "", **options):
    page = WORKER.page(browser, token, **options)
    page.goto(address)
    DRIVE.ready(page)
    DRIVE.wait_for(page, f"window.ordenApp.workspace.active?.kind === '{kind}'", "what the link leads to", CROSSING)
    ck.ready(DRIVE, page, kind)
    return page
def everywhere(devices: dict, count: int, what: str) -> None:
    for name, page in devices.items():
        DRIVE.waited(page, f"(JSON.parse({DOC} || '{{}}').orden?.ink ?? []).length === {count}", f"[{name}] {what}", CROSSING)
def drawn_together(browser, version: int) -> None:
    token, space = account("drawing", version)
    note = WORKER.request(f"/v1/spaces/{space}/notes", token, {"path": "Board.canvas", "content": BLANK})["note"]["id"]
    desk = WORKER.page(browser, token, **kit.DESK)
    opened(desk, "Board.canvas", "canvas")
    address = link(token, space, note)
    guest = joined(browser, address, "canvas", **kit.DESK)
    phone = WORKER.page(browser, token, **kit.PHONE)
    opened(phone, "Board.canvas", "canvas")
    devices = {"desk": desk, "guest": guest, "phone": phone}
    for name, page in devices.items():
        DRIVE.wait_for(page, OTHERS, f"[{name}] the others in the room", CROSSING)
    desk.keyboard.press("d")
    guest.keyboard.press("d")
    start = ck.middle(desk, -150, -100)
    ck.nib(desk, "mouseMoved", start)
    ck.nib(desk, "mousePressed", start, 1)
    for step in range(1, 30):
        ck.nib(desk, "mouseMoved", (start[0] + step * 10, start[1]), 1)
    guest.locator("svg.hands path").first.wait_for()
    guest.locator("svg.hands text").first.wait_for()
    DRIVE.shot(guest, f"hand-{version}")
    ck.nib(desk, "mouseReleased", (start[0] + 290, start[1]), 1)
    everywhere(devices, 1, "the line drawn on the desk")
    ways = {desk: ck.middle(desk, -150, 0), guest: ck.middle(guest, -150, 60)}
    for page, at in ways.items():
        ck.nib(page, "mousePressed", at, 1)
    for step in range(1, 30):
        for page, at in ways.items():
            ck.nib(page, "mouseMoved", (at[0] + step * 10, at[1]), 1)
    for page, at in ways.items():
        ck.nib(page, "mouseReleased", (at[0] + 290, at[1]), 1)
    everywhere(devices, 3, "both lines drawn at the same time")
    phone.locator(".cluster:visible button.pen").first.tap()
    ck.pen(phone, ck.middle(phone, -80, 120), ck.middle(phone, 80, 120))
    everywhere(devices, 4, "the line drawn on the phone")
    desk.keyboard.press("w")
    desk.mouse.click(*ck.middle(desk, 0, 180))
    desk.locator(".canvas:visible .node .cm-content").wait_for()
    desk.keyboard.type("Written on the desk")
    desk.keyboard.press("Escape")
    for name in ("guest", "phone"):
        devices[name].locator(".canvas:visible .node", has_text="Written on the desk").wait_for(timeout=CROSSING * 1000)
    ck.saved(desk)
    DRIVE.waited(phone, f"{DOC} === {json.dumps(desk.evaluate(f'() => {DOC}'))}", "the phone to hold the desk's very file", CROSSING)
    own = joined(browser, address, "canvas", token, **kit.DESK)
    DRIVE.check(not own.evaluate("() => window.ordenApp.workspace.active.note.shared"), "the owner's own link opened somebody else's canvas")
    everywhere({"own link": own}, 4, "every line")
@DRIVE.part(bare=True)
def first_sync(browser) -> None:
    drawn_together(browser, 1)
@DRIVE.part(bare=True)
def second_sync(browser) -> None:
    drawn_together(browser, 2)
@DRIVE.part(bare=True)
def paper_travels(browser) -> None:
    for version in (1, 2):
        token, space = account("paper", version)
        desk = WORKER.page(browser, token, **kit.DESK)
        there = f"async () => {{ await ({OPENED})(''); const at = window.ordenApp.workspace.activeSpace; return at?.name === '{SPACE}' && at.root }}"
        root = DRIVE.wait_for(desk, there, "the space", CROSSING)
        kit.put(desk, f"{root}/Lecture.pdf", kit.pdf([["First page"], ["Second page"]]), "application/pdf")
        opened(desk, "Lecture.pdf", "pages")
        DRIVE.wait_for(desk, f"{SHEETS} === 2", f"[v{version}] both pages where they were opened")
        path = desk.evaluate("() => window.ordenApp.workspace.active.path")
        note = DRIVE.wait_for(desk, f"window.ordenApp.sync.tracked({json.dumps(path)})?.id", "the notebook on the account", CROSSING)
        second = WORKER.page(browser, token, **kit.DESK)
        opened(second, "Lecture.pages", "pages")
        guest = joined(browser, link(token, space, note), "pages", **kit.DESK)
        for name, page in (("second device", second), ("guest", guest)):
            DRIVE.waited(page, f"{SHEETS} === 2", f"[v{version}] the paper drawn on the {name}", CROSSING)
raise SystemExit(DRIVE.play(
    "a canvas drawn on by everyone it is shared with loses nothing, and a notebook's paper goes along",
    WORKER.start,
    args=[
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
    ],
))
