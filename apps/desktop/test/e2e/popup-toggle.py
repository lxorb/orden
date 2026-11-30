import sys
from playwright.sync_api import Page
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong = DRIVE.say, DRIVE.wrong
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
START = """
async (path) => {
  await import('/src/lib/chats-client/src/view/host-here.ts')
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  const root = window.ordenApp.workspace.activeSpace?.root
  if (root) {
    for (const one of made.store.list) made.store.must(one.id).entry = { ...made.store.must(one.id).entry, root }
    made.store.list = made.store.list.map((one) => ({ ...one, root }))
  }
  useStore(made.store)
  window.__chats = made
  const { keepChats } = await import('/src/lib/spaces/src/space-chats.svelte.ts')
  if (root) keepChats(root, true)
  const { openChat } = await import('/src/lib/chats-client/src/view/open.ts')
  openChat(path)
}
"""
LAYERS = "() => [...document.querySelectorAll('.orden-layer, [role=menu], [role=dialog], [role=listbox]')].filter((one) => one.getClientRects().length && getComputedStyle(one).visibility !== 'hidden').length"
BUTTONS = """
() => [...document.querySelectorAll('button[aria-haspopup]:not([aria-haspopup=false]):not([disabled])')]
  .filter((one) => { const box = one.getBoundingClientRect(); return box.width > 4 && box.height > 4 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth && one.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !one.closest('.orden-layer, [role=menu], [role=dialog]') })
  .map((one, at) => { one.dataset.toggleProbe = String(at); return (one.getAttribute('aria-label') || one.title || one.textContent || '').trim().slice(0, 30) || `#${at}` })
"""
UNCOVERED = """
(at) => { const one = document.querySelector(`[data-toggle-probe='${at}']`); if (!one) return false
  const box = one.getBoundingClientRect(); const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
  return !!hit && one.contains(hit) }
"""
def wait_for(page: Page, expression: str, what: str, patience: float = 30) -> bool:
    return DRIVE.waited(page, expression, what, patience)
def shot(page: Page, name: str) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(300)
    DRIVE.shot(page, name)
def begin(page: Page, scheme: str, path: str, panel: bool) -> bool:
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    DRIVE.sign_in(page)
    page.evaluate(START, path)
    if panel:
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
    return wait_for(page, "document.querySelector('.chat-tab .head')", "the chat's head")
def clear(page: Page) -> None:
    for _ in range(3):
        page.keyboard.press("Escape")
    page.wait_for_timeout(250)
def twice(page: Page, selector: str, name: str) -> None:
    before = page.evaluate(LAYERS)
    try:
        page.click(selector, timeout=3000)
    except Exception:
        say(f"{name}: not pressable here, left out")
        return
    page.wait_for_timeout(450)
    opened = page.evaluate(LAYERS)
    marked = page.evaluate("(selector) => document.querySelector(selector)?.hasAttribute('data-opened') ?? false", selector)
    if opened <= before and not marked:
        say(f"{name}: opened nothing to close, left out")
        return
    if not page.evaluate(UNCOVERED, page.evaluate("(selector) => document.querySelector(selector)?.dataset.toggleProbe ?? ''", selector)):
        say(f"{name}: what it opened covers it, left out")
        clear(page)
        return
    page.click(selector, force=True)
    page.wait_for_timeout(450)
    after = page.evaluate(LAYERS)
    still = page.evaluate("(selector) => document.querySelector(selector)?.hasAttribute('data-opened') ?? false", selector)
    say(f"{name}: {before} layers, {opened} open, {after} after the second press")
    if after > before or still:
        wrong(f"{name}: a second press did not close what it opened")
    clear(page)
def sweep(page: Page, where: str) -> None:
    names = page.evaluate(BUTTONS)
    say(f"{where}: {len(names)} popup buttons: {names}")
    for at, name in enumerate(names):
        twice(page, f"[data-toggle-probe='{at}']", f"{where} {name}")
def pins(page: Page, scheme: str, prefix: str) -> None:
    pin = ".chat-tab .head button[aria-label='Pinned']"
    page.click(pin)
    if wait_for(page, "document.querySelector('.float[aria-label=Pinned] .none')", "the empty pins"):
        words = page.evaluate("() => document.querySelector('.float[aria-label=Pinned] .none').textContent.trim()")
        if "Nothing pinned" not in words or not page.evaluate("() => !!document.querySelector('.float[aria-label=Pinned] .none svg, .float[aria-label=Pinned] .none .mascot, .float[aria-label=Pinned] .none img')"):
            wrong(f"the empty pins show {words!r} without the mascot")
        shot(page, f"{prefix}-{scheme}-1-no-pins")
    page.click(pin, force=True)
    if not wait_for(page, "!document.querySelector('.float[aria-label=Pinned]')", "the pins to close on a second press", 5):
        wrong("the Pinned button did not close its popover on a second press")
    clear(page)
def desktop(page: Page, scheme: str) -> None:
    if not begin(page, scheme, "/spaces/Team/general.chat", panel=True):
        return
    pins(page, scheme, "desk")
    sweep(page, "desk")
    shot(page, f"desk-{scheme}-2-after")
def phone(page: Page, scheme: str) -> None:
    if not begin(page, scheme, "/spaces/Team/general.chat", panel=False):
        return
    tight = page.evaluate("() => !!document.querySelector(\".chat-tab .head button[aria-label='Pinned']\")")
    if tight:
        pins(page, scheme, "phone")
    sweep(page, "phone")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, device_scale_factor=2)
            desktop(page, scheme)
            page.context.close()
        page = DRIVE.page(
            browser,
            viewport={"width": 390, "height": 844},
            color_scheme="light",
            has_touch=True,
            is_mobile=True,
            device_scale_factor=2,
        )
        phone(page, "light")
        page.context.close()
    return DRIVE.verdict("every popup button closes what it opened when pressed again")
raise SystemExit(main())
