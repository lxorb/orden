from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
NAMES = ["Family", "Journal", "Team", "Lab", "Club"]
SHARED = ["Family", "Team", "Club"]
ROWS = """() => [...document.querySelectorAll('[data-spaces-open] [data-space-drop], [data-shared-line]')].map(
  (one) => one.hasAttribute('data-shared-line') ? '|' : one.querySelector('.orden-row-label')?.textContent)"""
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 800})
        page.emulate_media(color_scheme=scheme)
        DRIVE.open(page)
        page.evaluate(
            "async (names) => { const ws = window.ordenApp.workspace;"
            " for (const name of names) await ws.addSpace(name); await ws.showSpace(ws.spaces[0].id) }",
            NAMES,
        )
        wait_for(page, f"window.ordenApp.workspace.spaces.length >= {len(NAMES) + 1}", f"[{scheme}] the spaces")
        page.evaluate(
            "(shared) => { const ws = window.ordenApp.workspace;"
            " ws.sharedRoot = (root) => ws.spaces.some((one) => one.root === root && shared.includes(one.name)) }",
            SHARED,
        )
        page.evaluate("() => { window.ordenApp.workspace.panel = 'tree' }")
        wait_for(page, "document.querySelector('[data-space-drop=\"switcher\"]')", f"[{scheme}] the switcher")
        DRIVE.settled(page)
        page.locator('[data-space-drop="switcher"]').first.click()
        wait_for(page, "!!document.querySelector('[data-spaces-open] [data-shared-line]')", f"[{scheme}] the line")
        page.wait_for_timeout(300)
        rows = page.evaluate(ROWS)
        say(f"[{scheme}] the switcher: {rows}")
        line = rows.index("|") if "|" in rows else -1
        if line < 0 or rows.count("|") != 1:
            wrong(f"[{scheme}] not one line between own and shared spaces: {rows}")
        if [one for one in rows[line + 1 :]] != SHARED:
            wrong(f"[{scheme}] the shared spaces below the line are {rows[line + 1 :]}, not {SHARED}")
        if any(one in SHARED for one in rows[:line]):
            wrong(f"[{scheme}] a shared space sits above the line: {rows}")
        DRIVE.shot(page, f"{scheme}-switcher")
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the space switcher puts own spaces first, a line, then shared ones"))
