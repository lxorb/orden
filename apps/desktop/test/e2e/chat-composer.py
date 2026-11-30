import sys
from playwright.sync_api import Page
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong = DRIVE.say, DRIVE.wrong
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
THESIS = "/spaces/Team/thesis.chat"
START = """
async () => {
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
  openChat('""" + THESIS + """')
}
"""
MEASURE = """
() => {
  const box = document.querySelector('.chat-tab .composer .box')
  const tool = box?.querySelector(".tool[aria-label='Attach something']")
  if (!box || !tool) return null
  const middle = (rect) => rect.top + rect.height / 2
  const inked = (node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter((one) => one.height > 0)
    return rects.length ? middle(rects[rects.length - 1]) : null
  }
  const placeholder = box.querySelector('.placeholder')
  const lines = [...box.querySelectorAll('.cm-line')].filter((one) => one.textContent)
  const field = box.querySelector('.field')
  const scroller = box.querySelector('.cm-scroller')
  return {
    height: box.getBoundingClientRect().height,
    tool: middle(tool.getBoundingClientRect()),
    placeholder: placeholder ? inked(placeholder) : null,
    lines: lines.map(inked),
    clipped: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    above: field.getBoundingClientRect().top - box.getBoundingClientRect().top,
    below: box.getBoundingClientRect().bottom - field.getBoundingClientRect().bottom,
  }
}
"""
DAY = """
() => {
  const span = document.querySelector('.chat-tab .day span')
  if (!span) return null
  const style = getComputedStyle(span)
  return { border: style.borderTopWidth, background: style.backgroundColor, radius: style.borderTopLeftRadius, words: span.textContent }
}
"""
LEVEL = 1.5
def clip(page: Page, name: str) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(250)
    DRIVE.shot(page, name)
    box = page.locator(".chat-tab .composer").bounding_box()
    if box:
        DRIVE.shot(page, f"{name}-composer", clip=box)
def level(what: str, got: float | None, tool: float) -> None:
    if got is None:
        wrong(f"{what}: nothing to measure")
        return
    say(f"{what}: {got - tool:+.2f}px from the middle of the buttons")
    if abs(got - tool) > LEVEL:
        wrong(f"{what} sits {got - tool:+.1f}px off the middle of the + and emoji buttons")
def run(page: Page, name: str, scheme: str, touch: bool = False) -> None:
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    DRIVE.sign_in(page)
    page.evaluate(START)
    if not DRIVE.waited(page, "document.querySelectorAll('.chat-tab .message').length > 4", "the chat's rows", 30):
        return
    if touch:
        page.evaluate("() => document.documentElement.toggleAttribute('data-touch', true)")
        DRIVE.settled(page)
    day = page.evaluate(DAY)
    say(f"[{name}] the day line: {day}")
    if not day:
        wrong(f"[{name}] no day line")
    elif day["border"] != "0px" or day["background"] not in ("rgba(0, 0, 0, 0)", "transparent"):
        wrong(f"[{name}] the date in the day line still has an outline: {day}")
    one = page.evaluate(MEASURE)
    say(f"[{name}] empty: {one}")
    if not one:
        wrong(f"[{name}] no composer")
        return
    level(f"[{name}] the placeholder", one["placeholder"], one["tool"])
    if touch and one["height"] < 48:
        wrong(f"[{name}] the composer is {one['height']}px tall on a touch screen, under the 48px of a finger")
    clip(page, f"{name}-1-empty")
    page.click(".chat-tab .composer .cm-content")
    page.keyboard.type("On my way", delay=10)
    typed = page.evaluate(MEASURE)
    say(f"[{name}] one line: {typed}")
    level(f"[{name}] one typed line", typed["lines"][0] if typed["lines"] else None, typed["tool"])
    if abs(typed["height"] - one["height"]) > 0.5:
        wrong(f"[{name}] typing one line changed the composer's height {one['height']} -> {typed['height']}")
    clip(page, f"{name}-2-one-line")
    for words in ("second line", "third line"):
        page.keyboard.press("Shift+Enter")
        page.keyboard.type(words, delay=10)
    many = page.evaluate(MEASURE)
    say(f"[{name}] three lines: {many}")
    if len(many["lines"]) != 3:
        wrong(f"[{name}] three lines typed, {len(many['lines'])} drawn")
    elif many["height"] <= typed["height"] + 20:
        wrong(f"[{name}] the composer did not grow for three lines: {typed['height']} -> {many['height']}")
    else:
        level(f"[{name}] the last of three lines", many["lines"][-1], many["tool"])
        if many["clipped"] > 0.5:
            wrong(f"[{name}] three lines are cut by {many['clipped']}px")
        if abs(many["above"] - many["below"]) > LEVEL:
            wrong(f"[{name}] three lines sit unevenly: {many['above']:.1f}px above, {many['below']:.1f}px below")
    clip(page, f"{name}-3-three-lines")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, device_scale_factor=2)
            run(page, f"desk-{scheme}", scheme)
            page.context.close()
            page = DRIVE.page(
                browser,
                viewport={"width": 390, "height": 844},
                color_scheme=scheme,
                has_touch=True,
                is_mobile=True,
                device_scale_factor=2,
            )
            run(page, f"phone-{scheme}", scheme, touch=True)
            page.context.close()
    return DRIVE.verdict("the chat composer's words sit level with its buttons and the day lines have no outline")
raise SystemExit(main())
