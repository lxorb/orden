import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
GONE = ["Reload", "Unload tabs to the right", "Close tabs to the right", "Close all", "Full window"]
ARRANGE = """
async () => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom('# Plan\\n\\nWhat we are doing.\\n', root)
  await ws.noteFrom('# Other\\n\\nA note beside it.\\n', root)
  await ws.loadTree()
  for (const tab of [...ws.tabs]) ws.close(tab.id)
  for (const name of ['Plan', 'Other']) {
    const note = ws.notes.find((one) => one.name.startsWith(name))
    await ws.openEntry(note.path, { activate: true })
  }
  localStorage.setItem('orden:unload-tabs', 'yes')
  ws.showPanel('tree')
}
"""
TAB = "(name) => window.ordenApp.workspace.tabs.find((one) => one.shown.startsWith(name))?.id ?? null"
ROWS = """() => [...document.querySelectorAll('.rows .orden-row')].map((row) => ({
  label: row.querySelector('.orden-row-label')?.childNodes[0]?.textContent?.trim() ?? '',
  text: row.textContent.trim(),
}))"""
STATE = """() => ({
  on: window.ordenApp.fullscreen.on,
  filling: window.ordenApp.workspace.panes.fills === window.ordenApp.workspace.panes.focusedId,
  active: window.ordenApp.workspace.active?.shown ?? null,
  list: !!document.querySelector('aside'),
  leave: !!document.querySelector('button.leave[aria-label="Leave fullscreen"]'),
})"""
MENU = "!!document.querySelector('.rows .orden-row')"
def menu_of(page: Page, name: str) -> list[dict]:
    tab = page.evaluate(TAB, name)
    if tab is None:
        raise SystemExit(f"no {name} tab")
    page.locator(f'button.pick[data-tab="{tab}"]').first.click(button="right")
    wait_for(page, MENU, f"the {name} tab's menu")
    page.wait_for_timeout(250)
    return page.evaluate(ROWS)  # type: ignore[no-any-return]
def check_menu(page: Page, name: str, scheme: str) -> None:
    rows = menu_of(page, name)
    labels = [row["label"] for row in rows]
    say(f"[{scheme}] the {name} tab's menu: {json.dumps(labels)}")
    DRIVE.shot(page, f"{scheme}-menu-{name.lower()}")
    for gone in GONE:
        if gone in labels:
            wrong(f"[{scheme}] the {name} tab still offers {gone}")
    full = next((row for row in rows if row["label"] == "Fullscreen"), None)
    if full is None:
        wrong(f"[{scheme}] the {name} tab offers no Fullscreen")
    elif "F11" not in full["text"]:
        wrong(f"[{scheme}] Fullscreen does not say F11: {full['text']}")
    page.keyboard.press("Escape")
    wait_for(page, f"!{MENU}", f"[{scheme}] Escape shutting the {name} tab's menu")
def by_menu(page: Page, scheme: str) -> dict:
    menu_of(page, "Other")
    page.locator(".rows .orden-row", has_text="Fullscreen").first.click()
    wait_for(page, "window.ordenApp.fullscreen.on", f"[{scheme}] the menu's Fullscreen")
    page.wait_for_timeout(400)
    said = page.evaluate(STATE)
    say(f"[{scheme}] from the menu: {json.dumps(said)}")
    DRIVE.shot(page, f"{scheme}-menu-fullscreen")
    page.keyboard.press("F11")
    wait_for(page, "!window.ordenApp.fullscreen.on && !!document.querySelector('aside')", f"[{scheme}] F11 out")
    return said  # type: ignore[no-any-return]
def by_key(page: Page, scheme: str) -> dict:
    page.evaluate("(id) => window.ordenApp.workspace.activate(id)", page.evaluate(TAB, "Other"))
    page.locator(".cm-content").first.click()
    page.keyboard.press("F11")
    wait_for(page, "window.ordenApp.fullscreen.on", f"[{scheme}] F11")
    page.wait_for_timeout(400)
    said = page.evaluate(STATE)
    say(f"[{scheme}] from F11: {json.dumps(said)}")
    DRIVE.shot(page, f"{scheme}-key-fullscreen")
    page.keyboard.press("F11")
    wait_for(page, "!window.ordenApp.fullscreen.on && !!document.querySelector('aside')", f"[{scheme}] F11 out")
    return said  # type: ignore[no-any-return]
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 800}, color_scheme=scheme)
        DRIVE.open(page)
        page.evaluate(ARRANGE)
        page.evaluate("() => window.ordenApp.workspace.openWebsite()")
        wait_for(page, "document.querySelectorAll('button.pick').length === 3", f"[{scheme}] three tabs")
        check_menu(page, "Plan", scheme)
        web = page.evaluate("() => window.ordenApp.workspace.tabs.find((one) => one.kind === 'web')?.shown ?? ''")
        check_menu(page, web, scheme)
        page.evaluate("(id) => window.ordenApp.workspace.activate(id)", page.evaluate(TAB, "Plan"))
        menu = by_menu(page, scheme)
        if not menu["on"] or not menu["filling"] or menu["list"] or not menu["leave"]:
            wrong(f"[{scheme}] the menu's Fullscreen is not full screen: {menu}")
        if menu["active"] != "Other":
            wrong(f"[{scheme}] the menu's Fullscreen showed {menu['active']}, not the tab it was asked on")
        key = by_key(page, scheme)
        if menu != key:
            wrong(f"[{scheme}] the menu's Fullscreen {menu} is not what F11 does {key}")
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the tab menu is trimmed and its Fullscreen is F11"))
