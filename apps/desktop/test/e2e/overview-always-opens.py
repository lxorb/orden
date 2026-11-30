from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
SEED = """
async (scope) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root.replace(/\\/+$/, '')
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('orden')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const now = Date.now()
  await new Promise((resolve, reject) => {
    const change = db.transaction(['files', 'stats'], 'readwrite')
    for (const [name, content] of [['Plan.md', '# Plan\\n\\nWords.\\n'], ['Pinned.md', '# Pinned\\n\\nKept.\\n']]) {
      const path = `${root}/${name}`
      change.objectStore('files').put({ path, content, modified: now, created: now })
      change.objectStore('stats').put({ path, modified: now, created: now })
    }
    change.oncomplete = () => resolve()
    change.onerror = () => reject(change.error)
  })
  await ws.loadTree()
  for (const one of [...ws.bookmarks.list]) ws.bookmarks.toggle(one)
  ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: `${root}/Pinned.md`, is_dir: false }))
  await ws.openEntry(`${root}/Plan.md`)
  const home = ws.activeSpace.id
  await ws.addSpace('Empty')
  await ws.selectSpace(home)
  if (!ws.openOn('left')) ws.toggleSidebar('left')
  localStorage.setItem('orden:overview-spaces', scope)
  await new Promise((go) => setTimeout(go, 500))
}
"""
FRONT = """
async (kind) => {
  const ws = window.ordenApp.workspace
  const empty = ws.spaces.find((one) => one.name === 'Empty')
  const home = ws.spaces.find((one) => one.name !== 'Empty')
  if (kind === 'empty') {
    await ws.selectSpace(empty.id)
    return
  }
  if (ws.activeSpaceId !== home.id) await ws.selectSpace(home.id)
  const root = ws.activeSpace.root.replace(/\\/+$/, '')
  if (kind === 'note') await ws.openEntry(`${root}/Plan.md`)
  if (kind === 'web') ws.activate(ws.openPage('https://example.com/'))
  if (kind === 'chat') ws.activate(ws.openChat())
  if (kind === 'settings') ws.openSettings()
}
"""
LOOK = """
() => {
  const top = document.querySelector('.canvas .top')
  const blank = document.querySelector('.canvas .blank')
  const standing = [...document.querySelectorAll('[data-pane]')].filter((pane) => {
    const box = pane.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && !pane.style.transform && Number(getComputedStyle(pane).opacity) > 0.1 && !pane.classList.contains('lifted')
  })
  return {
    on: document.documentElement.dataset.overview !== undefined,
    top: top ? Number(getComputedStyle(top).opacity) : 0,
    standing: standing.map((pane) => pane.dataset.pane),
    current: document.querySelector('.canvas .window[aria-current="page"]')?.getAttribute('aria-label') ?? null,
    windows: document.querySelectorAll('.canvas .window').length,
    blank: blank && !blank.hidden ? blank.textContent.trim() : null,
    moved: [...document.querySelectorAll('[data-pane]')].filter((pane) => pane.style.transform).length,
  }
}
"""
def press(page: Page, way: str) -> None:
    if way == "button":
        page.locator("header .overview").first.click()
    else:
        page.keyboard.press("Alt")
        page.keyboard.press("Alt")
    page.wait_for_timeout(1500)
def drive(browser: Browser) -> None:
    for scope in ("this", "all"):
        page = DRIVE.page(browser, viewport={"width": 1400, "height": 900})
        DRIVE.open(page)
        page.evaluate(SEED, scope)
        wait_for(page, "() => document.querySelectorAll('.tiles .tile').length > 0", f"[{scope}] the Pinned essential")
        for kind in ("empty", "essential", "note", "web", "chat", "settings"):
            for way in ("button", "Alt Alt"):
                label = f"[{scope}] {kind} by {way}"
                if kind == "essential":
                    page.evaluate(FRONT, "note")
                    page.locator(".tiles .tile").first.click()
                    wait_for(page, "() => window.ordenApp.workspace.active?.essential != null", f"{label}: the essential in front")
                else:
                    page.evaluate(FRONT, kind)
                page.wait_for_timeout(700)
                front = page.evaluate("() => window.ordenApp.workspace.active?.shown ?? null")
                press(page, way)
                seen = page.evaluate(LOOK)
                shot(page, f"{scope}-{kind}-{way.replace(' ', '')}")
                if not seen["on"] or seen["top"] < 0.9:
                    wrong(f"{label}: the overview did not open ({seen})")
                elif seen["standing"]:
                    wrong(f"{label}: panes stand still under the overview: {seen['standing']}")
                elif kind == "empty" and scope == "this" and seen["blank"] != "No tabs in this space":
                    wrong(f"{label}: no empty state, {seen}")
                elif kind != "empty" and seen["current"] != front:
                    wrong(f"{label}: the tab in front, {front}, has no window ({seen})")
                else:
                    say(f"ok   {label}: open, {seen['windows']} windows, nothing left standing")
                press(page, way)
                after = page.evaluate(LOOK)
                if after["on"] or after["moved"] or page.locator(".canvas").count():
                    wrong(f"{label}: the overview did not go away cleanly ({after})")
        page.close()
raise SystemExit(DRIVE.run(drive, "the overview opens in every scope, with or without tabs, whatever tab is in front"))
