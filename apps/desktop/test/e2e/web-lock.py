from typing import Callable
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
SAVED = "https://example.com/saved"
AWAY = "https://example.org/away"
LATER = "https://example.net/later"
STATE = """
async (path) => {
  const ws = window.ordenApp.workspace
  const tab = ws.tabs.find((one) => one.path === path)
  const text = (await ws.noteText(path)) ?? ''
  return {
    locked: ws.itemMeta.valueOf(path, 'locked'),
    address: tab?.address ?? null,
    saved: (text.match(/URL=(.*)/) ?? [])[1]?.trim() ?? null,
    dot: !!tab && !!document.querySelector(`[data-tab="${tab.id}"] .orden-unsaved`),
    tab: tab?.id ?? null,
  }
}
"""
def check(what: str, held: bool) -> None:
    if held:
        say(f"ok   {what}")
    else:
        wrong(what)
def state(page: Page, path: str) -> dict:
    return page.evaluate(STATE, path)
def rows(page: Page) -> list[str]:
    page.click('.webbar button[aria-label="More"]')
    wait_for(page, "!!document.querySelector('[role=menu]')", "the dots' menu")
    page.wait_for_timeout(400)
    return page.evaluate(
        "() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.textContent.trim())"
    )
def pick(page: Page, label: str) -> None:
    page.get_by_role("menuitem", name=label, exact=True).click()
def flip(page: Page, label: str, other: str, scheme: str) -> None:
    listed = page.evaluate(
        "() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.textContent.trim())"
    )
    pick(page, label)
    page.wait_for_timeout(500)
    now = page.evaluate(
        "() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.textContent.trim())"
    )
    check(f"[{scheme}] {label} keeps the menu open", bool(now))
    at = next((n for n, one in enumerate(listed) if one.startswith(label)), -1)
    there = next((n for n, one in enumerate(now) if one.startswith(other)), -2)
    check(f"[{scheme}] and its row turns into {other} in place", at == there and len(now) == len(listed))
    page.keyboard.press("Escape")
    wait_for(page, "!document.querySelector('[role=menu]')", "the dots' menu to close")
def go(page: Page, url: str) -> None:
    field = page.locator(".webbar input.orden-field").first
    field.click()
    field.fill(url)
    field.press("Enter")
    page.wait_for_timeout(300)
def settles(page: Page, path: str, test: Callable[[dict], bool], what: str) -> dict:
    now = state(page, path)
    for _ in range(40):
        now = state(page, path)
        if test(now):
            break
        page.wait_for_timeout(150)
    check(what, test(now))
    return now
def drive(browser: Browser, scheme: str) -> None:
    page = DRIVE.page(browser, color_scheme=scheme, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    page.evaluate("(url) => window.ordenApp.workspace.openPage(url, 'plain')", SAVED)
    wait_for(page, "document.querySelector('.webbar')", "the web tab's bar")
    path = page.evaluate("async () => { const ws = window.ordenApp.workspace; return await ws.save(ws.active) }")
    say(f"[{scheme}] saved as {path}")
    if not path:
        wrong(f"[{scheme}] the page could not be saved in the space")
        return
    settles(page, path, lambda one: one["saved"] == SAVED and one["tab"] is not None, f"[{scheme}] the page is in the space")
    listed = rows(page)
    say(f"[{scheme}] the dots: {listed}")
    check(f"[{scheme}] no Save as a note", not any("Save as a note" in one for one in listed))
    check(f"[{scheme}] no Open in the browser", not any("Open in the browser" in one for one in listed))
    check(f"[{scheme}] a Lock page row", any(one.startswith("Lock page") for one in listed))
    shot(page, f"{scheme}-01-menu")
    flip(page, "Lock page", "Unlock page", scheme)
    settles(page, path, lambda one: one["locked"] == "true", f"[{scheme}] locked from the dots")
    go(page, AWAY)
    page.wait_for_timeout(2500)
    now = settles(page, path, lambda one: one["address"] == AWAY and one["dot"], f"[{scheme}] locked, the tab goes on and wears the dot")
    check(f"[{scheme}] and the saved page stays {SAVED}", now["saved"] == SAVED)
    shot(page, f"{scheme}-02-strayed")
    go(page, SAVED)
    settles(page, path, lambda one: one["address"] == SAVED and not one["dot"], f"[{scheme}] back on the saved page, the dot goes")
    go(page, AWAY)
    settles(page, path, lambda one: one["dot"], f"[{scheme}] away again, the dot is back")
    listed = rows(page)
    check(f"[{scheme}] an Unlock page row", any(one.startswith("Unlock page") for one in listed))
    shot(page, f"{scheme}-03-menu-locked")
    flip(page, "Unlock page", "Lock page", scheme)
    settles(page, path, lambda one: one["locked"] is None and one["saved"] == AWAY and not one["dot"], f"[{scheme}] unlocked, the saved page catches up and the dot goes")
    go(page, LATER)
    settles(page, path, lambda one: one["saved"] == LATER and not one["dot"], f"[{scheme}] unlocked, the saved page follows")
    rows(page)
    flip(page, "Lock page", "Unlock page", scheme)
    settles(page, path, lambda one: one["locked"] == "true", f"[{scheme}] locked again")
    go(page, AWAY)
    page.wait_for_timeout(2500)
    now = settles(page, path, lambda one: one["dot"], f"[{scheme}] locked again, the dot comes back")
    check(f"[{scheme}] and the saved page is where it was locked", now["saved"] == LATER)
    page.evaluate("(id) => window.ordenApp.workspace.close(id)", now["tab"])
    page.evaluate("() => { window.__opened = []; window.open = (url) => { window.__opened.push(String(url)); return null } }")
    page.evaluate("(path) => window.ordenApp.workspace.openEntry(path, { activate: true })", path)
    wait_for(page, "window.__opened.length > 0", "the page opened again")
    opened = page.evaluate("() => window.__opened")
    say(f"[{scheme}] opened again: {opened}")
    check(f"[{scheme}] opened again it is the saved page", opened[0] == LATER)
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        drive(browser, "light")
        drive(browser, "dark")
    return DRIVE.verdict("a locked web page goes anywhere and keeps the page it was locked on")
raise SystemExit(main())
