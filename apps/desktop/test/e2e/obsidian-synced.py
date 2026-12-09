import json
import tempfile
import time
from pathlib import Path
from playwright.sync_api import Browser, Page, Route
import harness
from harness import complete_import, Drive

DRIVE = Drive(__file__, served=False)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
ORIGIN = harness.worker_origin()
OWNER = "vault@example.com"
PATIENCE = 60
DUE = "📅 2026-10-06"
FILES = {
    "Plan.md": f"The plan.\n\n- [ ] Ship it {DUE}\n- [ ] Water the plants 🔁 every day {DUE}\n",
    "Extras/Vorlagen/Meeting.md": "Notes\n",
    ".obsidian/app.json": "{}",
    ".obsidian/templates.json": '{"folder":"Extras/Vorlagen"}',
}
OLDER = [".obsidian/app.json", ".obsidian/core-plugins.json"]
BESIDE = {"Opened": [*OLDER, ".obsidian/workspace.json"], "Older": OLDER}
HERE = "window.ordenApp?.workspace?.spaces?.find((one) => one.name === 'Brain')"
FLAGS = "() => [...document.querySelectorAll('.orden-task-chip')].filter((one) => one.textContent.includes('⚑')).length"
def device(browser: Browser, label: str, token: str) -> Page:
    context = browser.new_context(viewport={"width": 1180, "height": 800})
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[{label}] page error: {error}"))
    return page
def opened(page: Page, label: str) -> None:
    page.goto(ORIGIN, wait_until="domcontentloaded")
    DRIVE.wait_for(page, f"!!{HERE}", f"[{label}] the space", PATIENCE)
    page.evaluate(f"() => window.ordenApp.workspace.showSpace({HERE}.id)")
    plan(page, label)
def plan(page: Page, label: str) -> None:
    found = "window.ordenApp.workspace.notes.find((one) => one.path.endsWith('/Plan.md'))"
    DRIVE.wait_for(page, f"!!{found}", f"[{label}] the note", PATIENCE)
    page.evaluate(f"() => window.ordenApp.workspace.openEntry({found}.path, {{ activate: true }})")
    page.locator(".cm-content .orden-checkbox").first.wait_for(state="visible", timeout=PATIENCE * 1000)
def deadlines(page: Page, label: str) -> None:
    if DRIVE.waited(page, f"({FLAGS})() >= 2", f"[{label}] both due dates as deadlines", 20):
        say(f"ok   [{label}] reads the due dates as deadlines")
    shot(page, label.replace(" ", "-"))
def without_vault(route: Route) -> None:
    answer = route.fetch()
    body = answer.json()
    for space in body.get("spaces", []):
        space.pop("vault", None)
    route.fulfill(response=answer, json=body)
def brought(page: Page, root: Path) -> None:
    DRIVE.choosers(page)
    page.goto(ORIGIN, wait_until="domcontentloaded")
    DRIVE.ready(page)
    page.evaluate("() => window.ordenApp.settings.show('import')")
    row = page.locator(".orden-setting", has_text="Obsidian").get_by_role("button", name="Import")
    with page.expect_file_chooser() as chooser:
        row.click()
    chooser.value.set_files(str(root))
    page.locator(".import .actions button", has_text="Complete Import").wait_for(state="visible", timeout=60000)
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    complete_import(page)
    plan(page, "desk")
def until(page: Page, look, what: str) -> None:
    end = time.monotonic() + PATIENCE
    while time.monotonic() < end:
        if look():
            say(f"ok   {what}")
            return
        page.wait_for_timeout(500)
    wrong(f"never: {what}")
def drive(browser: Browser, worker: harness.Worker, token: str, root: Path) -> None:
    desk = device(browser, "desk", token)
    brought(desk, root)
    deadlines(desk, "desk")
    def told() -> bool:
        rows = worker.query("select vault from spaces where name = 'Brain'")
        return bool(rows) and rows[0]["vault"] == "Extras/Vorlagen"
    until(desk, told, "[desk] the account knows the vault and its templates folder")
    def words() -> str:
        rows = worker.query("select n.id from notes n join spaces s on s.id = n.space_id where s.name = 'Brain' and n.path = 'Plan.md' and n.deleted = 0")
        return worker.request(f"/v1/notes/{rows[0]['id']}", token=token)["content"] if rows else ""
    until(desk, lambda: DUE in words(), "[desk] the note is on the account")
    other = device(browser, "other", token)
    other.route("**/v1/spaces", without_vault)
    opened(other, "other")
    other.wait_for_timeout(3000)
    if other.evaluate(FLAGS):
        wrong("[other] an account that says nothing still made the due dates deadlines")
    else:
        say("ok   [other] from an account that says nothing, the due dates stay start dates, as before")
    other.locator(".cm-content .orden-checkbox").nth(1).click()
    other.locator(".cm-content .orden-checkbox").nth(0).click()
    until(other, lambda: words().count("- [x]") == 2, "[other] both todos are ticked on the account")
    after = words()
    if after == FILES["Plan.md"].replace("[ ]", "[x]"):
        say("ok   [other] ticking there kept every date a due date")
    else:
        wrong(f"[other] ticking rewrote the dates: {after!r}")
    other.unroute("**/v1/spaces", without_vault)
    opened(other, "other")
    deadlines(other, "other after the account says so")
    third = device(browser, "third", token)
    opened(third, "third")
    deadlines(third, "third")
    beside(desk, worker)
def beside(desk: Page, worker: harness.Worker) -> None:
    for name, settings in BESIDE.items():
        desk.evaluate(
            """async ([name, files]) => {
              const ws = window.ordenApp.workspace
              const { root } = await ws.addSpace(name)
              const { writeFile } = await window.ordenApp.tasks()
              for (const [path, text] of Object.entries(files)) await writeFile(`${root}/${path}`, text)
            }""",
            [name, {**dict.fromkeys(settings, "{}"), "Plan.md": FILES["Plan.md"]}],
        )
    def kept(name: str) -> str | None:
        rows = worker.query(f"select vault from spaces where name = '{name}'")
        return rows[0]["vault"] if rows else None
    until(desk, lambda: len(worker.query("select id from spaces where name in ('Opened', 'Older')")) == 2, "[desk] both spaces are on the account")
    opened(desk, "desk")
    until(desk, lambda: kept("Older") == "", "[desk] a space an older import made is told as a vault")
    desk.wait_for_timeout(3000)
    if kept("Opened") is None:
        say("ok   [desk] a space opened in Obsidian is told as no vault")
    else:
        wrong("[desk] a space opened in Obsidian became a vault for everyone")
    for name in BESIDE:
        desk.evaluate("(name) => { const ws = window.ordenApp.workspace; return ws.showSpace(ws.spaces.find((one) => one.name === name).id) }", name)
        DRIVE.wait_for(desk, f"window.ordenApp.workspace.notes.some((one) => one.path.includes('/{name}/') && one.path.endsWith('/Plan.md'))", f"[desk] {name}", PATIENCE)
        plan(desk, "desk")
        if name == "Older":
            deadlines(desk, "desk older import")
            continue
        desk.wait_for_timeout(2000)
        if desk.evaluate(FLAGS):
            wrong("[desk] a space opened in Obsidian reads its start dates as deadlines")
        else:
            say("ok   [desk] a space opened in Obsidian keeps its start dates")
        shot(desk, "desk-opened-in-obsidian")
def main() -> int:
    worker = harness.Worker(DRIVE)
    with tempfile.TemporaryDirectory() as made, DRIVE.session() as browser:
        root = Path(made) / "Brain"
        for name, text in FILES.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text, encoding="utf-8")
        worker.start()
        drive(browser, worker, worker.account(OWNER), root)
    return DRIVE.verdict("an imported vault reads its due dates as deadlines on every device")
raise SystemExit(main())
