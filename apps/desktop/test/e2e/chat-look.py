import json
import sys
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive
from phone_kit import PROBE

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
  const { openChat } = await import('/src/lib/chats-client/src/view/open.ts')
  openChat('""" + THESIS + """')
}
"""
ID_OF = "(key) => window.__chats.store.ordered(window.__chats.thesis).find((one) => one.body === key || one.files.some((file) => file.name === key))?.id ?? null"
ROW = "document.querySelector(`.chat-tab .message[data-message='${id}']`)"
ESTIMATES = """
async () => {
  const { estimate } = await import('/src/lib/chats-client/src/view/estimate.ts')
  const box = document.querySelector('.chat-tab .scroller')
  const out = []
  for (const message of window.__chats.store.ordered(window.__chats.thesis)) {
    const row = document.querySelector(`.chat-tab .message[data-message='${message.id}']`)
    if (!row || message.poll || message.preview || message.quote !== undefined) continue
    const head = row.classList.contains('head')
    const drawn = row.closest('.slot').getBoundingClientRect().height
    const guessed = estimate({ kind: 'message', key: message.id, head, pending: false, seen: [], message }, box.clientWidth)
    out.push({ body: message.body.slice(0, 24) || message.files[0]?.name || '', drawn, guessed })
  }
  return out
}
"""
def wait_for(page: Page, expression: str, what: str, patience: float = 30) -> bool:
    return DRIVE.waited(page, expression, what, patience)
def shot(page: Page, name: str) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(300)
    DRIVE.shot(page, name)
def begin(page: Page, scheme: str, panel: bool) -> bool:
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    DRIVE.sign_in(page)
    page.evaluate(START)
    if panel:
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
    return wait_for(page, "document.querySelectorAll('.chat-tab .message').length > 4", "the chat's rows")
def bring(page: Page, body: str) -> Any:
    id = page.evaluate(ID_OF, body)
    if not id:
        wrong(f"the seed has no message {body!r}")
        return None
    for top in ("box.scrollHeight", "0"):
        page.evaluate(f"() => {{ const box = document.querySelector('.chat-tab .scroller'); box.scrollTop = {top} }}")
        DRIVE.settled(page)
        if page.evaluate(f"(id) => !!{ROW}", id):
            page.evaluate(f"(id) => {ROW}.scrollIntoView({{ block: 'center' }})", id)
            DRIVE.settled(page)
            return id
    wrong(f"the message {body!r} never drew")
    return None
def moving(page: Page, selector: str) -> int:
    return page.evaluate(  # type: ignore[no-any-return]
        "(selector) => [...document.querySelectorAll(selector)].flatMap((one) => one.getAnimations({ subtree: true })).filter((one) => one.playState === 'running' && Number(one.effect?.getComputedTiming().duration) > 0).length",
        selector,
    )
def words(page: Page) -> None:
    size, row = page.evaluate("() => { const one = document.querySelector('.chat-tab .message'); return [parseFloat(getComputedStyle(one).fontSize), parseFloat(getComputedStyle(one).getPropertyValue('--text-row'))] }")
    say(f"chat words are {size}px, other rows {row}px")
    if abs(size - row - 1) > 0.01:
        wrong(f"chat words are {size}px, not a notch over the rows' {row}px")
def estimates(page: Page) -> None:
    rows = page.evaluate(ESTIMATES)
    off = [row for row in rows if abs(row["drawn"] - row["guessed"]) > max(8, row["drawn"] * 0.2)]
    say(f"estimated {len(rows)} rows, worst off by {max((abs(r['drawn'] - r['guessed']) for r in rows), default=0):.0f}px")
    for row in off:
        wrong(f"row {row['body']!r} drew {row['drawn']:.0f}px tall but was estimated at {row['guessed']:.0f}px")
def picture(page: Page, scheme: str, prefix: str) -> None:
    if not bring(page, "whiteboard.webp"):
        return
    one = page.locator(".chat-tab .message .one.orden-picture").last
    box = one.bounding_box()
    say(f"the whiteboard draws {box and round(box['width'])}x{box and round(box['height'])}")
    if prefix == "desk" and box and round(box["width"]) != 480:
        wrong(f"a wide picture is {box['width']:.0f}px wide, not 480")
    one.hover()
    page.wait_for_timeout(500)
    zoom = page.evaluate("() => [...document.querySelectorAll('.chat-tab .orden-picture img')].map((one) => getComputedStyle(one).transform).filter((one) => one !== 'none')")
    if zoom:
        wrong(f"a hovered picture is transformed: {zoom}")
    clock = page.evaluate("() => { const one = [...document.querySelectorAll('.chat-tab .hover-time')].find((time) => getComputedStyle(time).opacity === '1'); if (!one) return null; const range = document.createRange(); range.selectNodeContents(one); return [one.textContent.trim(), new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size] }")
    say(f"the gutter's time reads {clock}")
    if clock and (any(c.isalpha() for c in clock[0]) or clock[1] != 1):
        wrong(f"the gutter's time {clock[0]!r} carries a day period or wraps onto {clock[1]} lines")
    cursors = page.evaluate("() => [...new Set([...document.querySelectorAll('.chat-tab .orden-picture, .chat-tab .body img')].map((one) => getComputedStyle(one).cursor))]")
    say(f"pictures point with {cursors}")
    if cursors != ["pointer"]:
        wrong(f"a picture that opens the lightbox shows the cursor {cursors}, not a pointing hand")
    shot(page, f"{prefix}-{scheme}-1-picture")
def reactions(page: Page, scheme: str, prefix: str) -> None:
    pinned = bring(page, "Defence is on **14 November**, room HG F 3. Slides due the week before.")
    if not pinned:
        return
    shot(page, f"{prefix}-{scheme}-2-reactions")
    colors = page.evaluate(
        f"(id) => [...{ROW}.querySelectorAll('.reactions .reaction:not(.more)')].map((one) => [one.classList.contains('is-on'), getComputedStyle(one).backgroundColor, getComputedStyle(one).borderTopStyle])",
        pinned,
    )
    say(f"chips: {colors}")
    if len({background for mine, background, _ in colors if mine} & {background for mine, background, _ in colors if not mine}):
        wrong("a chip of mine has the same fill as one I did not react with")
    if prefix == "desk" and any(border != "none" for _, _, border in colors):
        wrong("a reaction chip still has an outline")
    page.evaluate(f"(id) => {ROW}.querySelector('.reactions .reaction:not(.is-on):not(.more)').click()", pinned)
    page.wait_for_timeout(40)
    overlapping = page.evaluate(f"(id) => Math.max(...[...{ROW}.querySelectorAll('.reactions .counter')].map((one) => one.children.length))", pinned)
    if overlapping < 2:
        wrong("the count changed without the old number leaving")
    wait_for(page, f"(() => {{ const id = '{pinned}'; return [...{ROW}.querySelectorAll('.reactions .reaction.is-on')].length === 2 }})()", "my 👍")
    fresh = bring(page, "Reading it tonight")
    if not fresh:
        return
    page.evaluate(f"(id) => window.__chats.store.react(window.__chats.thesis, id, '🚀', true)", fresh)
    page.wait_for_timeout(30)
    rising = moving(page, f".chat-tab .message[data-message='{fresh}'] .reactions")
    say(f"a first reaction moves with {rising} animations")
    if rising == 0:
        wrong("a message's first reaction appeared without motion")
    shot(page, f"{prefix}-{scheme}-3-reacted")
    page.evaluate(f"(id) => window.__chats.store.react(window.__chats.thesis, id, '🚀', false)", fresh)
    page.wait_for_timeout(30)
    leaving = moving(page, f".chat-tab .message[data-message='{fresh}'] .reactions")
    if leaving == 0:
        wrong("the last reaction vanished without motion")
    wait_for(page, f"(() => {{ const id = '{fresh}'; return !{ROW}.querySelector('.reactions') }})()", "the 🚀 gone")
def desktop(page: Page, scheme: str) -> None:
    if not begin(page, scheme, panel=True):
        return
    words(page)
    shot(page, f"desk-{scheme}-0-chat")
    estimates(page)
    picture(page, scheme, "desk")
    reactions(page, scheme, "desk")
def still(page: Page) -> None:
    if not begin(page, "light", panel=True):
        return
    fresh = bring(page, "Reading it tonight")
    if not fresh:
        return
    page.evaluate(f"(id) => window.__chats.store.react(window.__chats.thesis, id, '🚀', true)", fresh)
    page.wait_for_timeout(30)
    moved = moving(page, f".chat-tab .message[data-message='{fresh}']")
    say(f"with reduced motion a reaction moves with {moved} animations")
    if moved:
        wrong("a reaction moved although the system asks for reduced motion")
FACES = """() => Object.fromEntries([...document.querySelectorAll('.chat-tab .message')].flatMap((row) => {
  const button = row.querySelector('button.avatar')
  const box = button?.getBoundingClientRect()
  if (!button || !box.height || box.bottom < 0 || box.top > innerHeight) return []
  const at = row.getBoundingClientRect()
  const face = button.querySelector('.face').getBoundingClientRect()
  const main = row.querySelector('.main').getBoundingClientRect()
  return [[row.dataset.message, { who: button.getAttribute('aria-label'), hit: [box.width, box.height],
    placed: [face.left - at.left, face.top - at.top, face.width, face.height, main.left - at.left, main.top - at.top] }]]
}))"""
TOUCH = "(on) => document.documentElement.toggleAttribute('data-touch', on)"
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
def faces(browser: Browser) -> None:
    page = DRIVE.page(
        browser,
        viewport={"width": 393, "height": 852},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
        device_scale_factor=2,
    )
    if begin(page, "light", panel=False):
        measured(page)
    page.context.close()
def measured(page: Page) -> None:
    if not page.evaluate("() => document.documentElement.hasAttribute('data-touch')"):
        wrong("the phone at 393px is not taken for a touch screen")
        return
    page.evaluate("() => { const box = document.querySelector('.chat-tab .scroller'); box.scrollTop = box.scrollHeight }")
    DRIVE.settled(page)
    touched = page.evaluate(FACES)
    probed = json.loads(page.evaluate(PROBE))
    shot(page, "phone-faces-touch")
    page.evaluate(TOUCH, False)
    DRIVE.settled(page)
    plain = page.evaluate(FACES)
    page.evaluate(TOUCH, True)
    both = [id for id in touched if id in plain]
    if not both:
        wrong(f"at 393px no pressable face to measure: {touched} on touch, {plain} without")
        return
    for id in both:
        now, was = touched[id], plain[id]
        if min(now["hit"]) < 47.5:
            wrong(f"at 393px on a touch screen {now['who']}'s face is {now['hit']} to press, not a touch target")
        if any(abs(a - b) > 0.5 for a, b in zip(now["placed"], was["placed"], strict=True)):
            wrong(f"at 393px the touch reach moved {now['who']}'s face or message: {was['placed']} became {now['placed']}")
    near = [one for one in probed["small"] + probed["crowded"] if "button.avatar" in one]
    if near:
        wrong(f"at 393px on a touch screen a face is small or on another target: {near}")
    say(f"393px on a touch screen: {len(both)} faces, each {touched[both[0]]['hit']} to press, drawn where they are without touch")
    pressed(page, f"[data-message='{both[0]}'] button.avatar")
PRESSED = """(selector) => {
  const button = document.querySelector(selector)
  const box = button.getBoundingClientRect()
  const face = button.querySelector('.face').getBoundingClientRect()
  const shade = getComputedStyle(button, '::after')
  return {
    shade: [box.left + parseFloat(shade.left), box.top + parseFloat(shade.top), box.right - parseFloat(shade.right), box.bottom - parseFloat(shade.bottom)],
    face: [face.left, face.top, face.right, face.bottom] }
}"""
def pressed(page: Page, selector: str) -> None:
    held = page.evaluate(PRESSED, selector)
    say(f"the shade of a face held down: {held}")
    if any(abs(a - b) > 0.5 for a, b in zip(held["shade"], held["face"], strict=True)):
        wrong(f"a face held down darkens {held['shade']}, not its picture {held['face']}")
def phone(page: Page, scheme: str) -> None:
    if not begin(page, scheme, panel=False):
        return
    words(page)
    shot(page, f"phone-{scheme}-0-chat")
    picture(page, scheme, "phone")
    reactions(page, scheme, "phone")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, device_scale_factor=2)
            desktop(page, scheme)
            page.context.close()
            page = DRIVE.page(
                browser,
                viewport={"width": 390, "height": 844},
                color_scheme=scheme,
                has_touch=True,
                is_mobile=True,
                device_scale_factor=2,
            )
            phone(page, scheme)
            page.context.close()
        faces(browser)
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, reduced_motion="reduce")
        still(page)
        page.context.close()
    return DRIVE.verdict("chat words and pictures are larger, pictures keep still, reactions are solid and move unless motion is reduced")
raise SystemExit(main())
