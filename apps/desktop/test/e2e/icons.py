import base64
import json
import time
from typing import Any
import harness
import kit
from harness import Drive
from tree_kit import menu, row, write

DRIVE = Drive(__file__)
WORKER = harness.Worker(DRIVE)
NOTES = {
    "Launch.md": "---\nicon: 🚀\n---\nsoon\n",
    "Burning.md": "---\nicon: flame\nicon-color: orange\n---\nurgent\n",
    "Roadmap.canvas": '{"nodes":[],"edges":[]}',
    "Reading/One.md": "one\n",
}
PICKER = '[role="dialog"][aria-label="Choose an icon"]'
PICTURE = f"data:image/png;base64,{base64.b64encode(kit.png(8, 8)).decode()}"
WORN = """() => {
  const ws = window.ordenApp.workspace
  const space = ws.spaces.find((one) => one.name === 'Home')
  return JSON.stringify([ws.iconFor(space?.id), ws.folderIcons.iconOf(`${space?.root}/Work`)])
}"""
def pick(page: Any, at: str, words: str, one_colour: bool = False, tint: str = "") -> None:
    menu(page, at, "Choose an icon")
    page.locator(f"{PICKER} label.tick input").set_checked(one_colour)
    page.locator(f"{PICKER} input.orden-field").fill(words)
    if tint:
        page.locator(f"{PICKER} .tints").get_by_role("button", name=tint).click()
    drawn = "svg" if one_colour else ".emoji, svg"
    page.locator(f'{PICKER} .grid button.cell[aria-label="{words}"]').filter(has=page.locator(drawn)).first.click()
    page.locator(PICKER).wait_for(state="detached")
def marks(page: Any, when: str) -> None:
    for at, drawn in (
        ("Launch.md", ".mark .emoji:text('🚀')"),
        ("Burning.md", ".mark svg[style*='color']"),
        ("Roadmap.canvas", ".mark svg[style*='color']"),
        ("Reading", ".mark .emoji:text('🤔')"),
    ):
        DRIVE.check(row(page, at).locator(drawn).count() == 1, f"{at} does not wear its icon{when}")
@DRIVE.part(**kit.DESK)
def chosen(page) -> None:
    write(page, NOTES)
    pick(page, "Roadmap.canvas", "thinking face", one_colour=True, tint="Blue")
    pick(page, "Reading", "thinking face")
    row(page, "Reading").locator(".emoji").wait_for()
    row(page, "Roadmap.canvas").locator(".mark svg[style*='color']").wait_for()
    marks(page, "")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    row(page, "Reading").locator(".emoji").wait_for()
    row(page, "Roadmap.canvas").locator(".mark svg[style*='color']").wait_for()
    marks(page, " after a restart")
    menu(page, "Launch.md", "Choose an icon")
    page.locator(PICKER).get_by_role("button", name="Remove icon").click()
    row(page, "Launch.md").locator(".emoji").wait_for(state="detached")
@DRIVE.part(bare=True)
def synced(browser) -> None:
    WORKER.start()
    token = WORKER.account("icons@example.com")
    space = WORKER.request("/v1/spaces", token, {"name": "Home"})["space"]["id"]
    WORKER.request(f"/v1/spaces/{space}/notes", token, {"path": "Work/Plan.md", "content": "# Plan\n"})
    def opened(page: Any) -> None:
        home = "window.ordenApp?.workspace?.spaces?.find((one) => one.name === 'Home')"
        DRIVE.wait_for(page, f"!!{home}", "Home")
        page.evaluate(f"() => window.ordenApp.workspace.showSpace({home}.id)")
    def on_account() -> list[str]:
        held = WORKER.query(f"select icon, icons from spaces where id = '{space}'")[0]
        return [held["icon"], json.loads(held["icons"] or "{}").get("Work")]
    desk = WORKER.page(browser, token, **kit.DESK)
    opened(desk)
    desk.evaluate(
        """(picture) => {
          const ws = window.ordenApp.workspace
          const space = ws.spaces.find((one) => one.name === 'Home')
          ws.setIcon(space.id, picture)
          ws.setFolderIcon(`${space.root}/Work`, picture)
        }""",
        PICTURE,
    )
    end = time.monotonic() + 60
    while on_account() != [PICTURE, PICTURE] and time.monotonic() < end:
        desk.wait_for_timeout(500)
    DRIVE.check(on_account() == [PICTURE, PICTURE], "a picture chosen as an icon did not reach the account")
    want = f"({WORN})() === {json.dumps(json.dumps([PICTURE, PICTURE], separators=(',', ':')))}"
    desk.reload(wait_until="domcontentloaded")
    opened(desk)
    desk.evaluate("() => window.ordenApp.sync.nudge('everywhere')")
    DRIVE.wait_for(desk, "window.ordenApp.sync.status !== 'syncing'", "the account to answer")
    DRIVE.waited(desk, want, "the picture on the space and the folder after a restart")
    other = WORKER.page(browser, token, **kit.DESK)
    opened(other)
    DRIVE.waited(other, want, "the picture on another device", 60)
raise SystemExit(DRIVE.play("an icon chosen stays on the note, the canvas, the folder and the space, on every device"))
