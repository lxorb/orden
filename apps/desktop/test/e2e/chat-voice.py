import sys
from typing import Any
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
  const { openChat } = await import('/src/lib/chats-client/src/view/open.ts')
  openChat('""" + THESIS + """')
}
"""
ID_OF = "(key) => window.__chats.store.ordered(window.__chats.thesis).find((one) => one.body === key || one.files.some((file) => file.name === key))?.id ?? null"
ROW = "document.querySelector(`.chat-tab .message[data-message='${id}']`)"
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
VOICE = ".chat-tab .voice"
def head_at(page: Page) -> float:
    return page.evaluate(f"() => {{ const head = document.querySelector('{VOICE} .head'); const bars = head.parentElement.getBoundingClientRect(); const box = head.getBoundingClientRect(); return (box.left + box.width / 2 - bars.left) / bars.width }}")  # type: ignore[no-any-return]
def voice(page: Page, scheme: str, prefix: str) -> None:
    if not bring(page, "voice.webm"):
        return
    count = page.evaluate(f"() => document.querySelectorAll('{VOICE} .bar').length")
    width = page.evaluate(f"() => document.querySelector('{VOICE} .bar').getBoundingClientRect().width")
    say(f"the wave has {count} bars, each {width:.1f}px wide")
    if count >= 64 or width < 2:
        wrong(f"the wave is still fine grained: {count} bars of {width:.1f}px")
    room = page.evaluate(
        f"""() => {{
          const voice = document.querySelector('{VOICE}')
          const last = [...voice.querySelectorAll('.bar')].at(-1).getBoundingClientRect()
          const bars = voice.querySelector('.bars').getBoundingClientRect()
          const time = voice.querySelector('.time').getBoundingClientRect()
          return {{ wave: time.left - last.right, box: time.left - bars.right }}
        }}"""
    )
    say(f"room left of the time: {room}")
    if room["wave"] < 7.5 or abs(room["wave"] - room["box"]) > 0.5:
        wrong(f"the time does not stand 8px clear of the wave: {room}")
    if abs(head_at(page)) > 0.02:
        wrong(f"the playhead starts at {head_at(page):.2f}, not at the start")
    shot(page, f"{prefix}-{scheme}-1-voice")
    bars = page.locator(f"{VOICE} .bars").bounding_box()
    if not bars:
        wrong("the wave has no box")
        return
    y = bars["y"] + bars["height"] / 2
    page.mouse.click(bars["x"] + bars["width"] * 0.5, y)
    page.wait_for_timeout(200)
    if abs(head_at(page) - 0.5) > 0.05:
        wrong(f"a press in the middle put the playhead at {head_at(page):.2f}")
    page.mouse.move(bars["x"] + bars["width"] * 0.2, y)
    page.mouse.down()
    page.mouse.move(bars["x"] + bars["width"] * 0.8, y, steps=6)
    page.wait_for_timeout(100)
    dragged = head_at(page)
    page.mouse.up()
    say(f"dragged the playhead to {dragged:.2f}")
    if abs(dragged - 0.8) > 0.05:
        wrong(f"dragging put the playhead at {dragged:.2f}, not 0.8")
    shot(page, f"{prefix}-{scheme}-2-seeked")
    page.focus(f"{VOICE} .bars")
    page.keyboard.press("Home")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    now = page.evaluate(f"() => document.querySelector('{VOICE} .bars').getAttribute('aria-valuenow')")
    if now != "5":
        wrong(f"Home then ArrowRight left the voice at {now}s, not 5")
    page.click(f"{VOICE} button[aria-label=Transcribe]")
    if wait_for(page, f"!!document.querySelector('{VOICE} ~ .heard-failed, {VOICE} ~ .heard-words, .chat-tab .heard-failed, .chat-tab .heard-words:not(.loading)')", "the transcript or its failure", 20):
        failed = page.evaluate("() => !!document.querySelector('.chat-tab .heard-failed button')")
        say(f"transcribing {'failed with a Retry' if failed else 'gave words'}")
        shot(page, f"{prefix}-{scheme}-3-transcribed")
def touch(page: Page) -> None:
    if not bring(page, "voice.webm"):
        return
    bars = page.locator(f"{VOICE} .bars").bounding_box()
    if bars:
        page.touchscreen.tap(bars["x"] + bars["width"] * 0.3, bars["y"] + bars["height"] / 2)
        page.wait_for_timeout(200)
        if abs(head_at(page) - 0.3) > 0.05:
            wrong(f"a tap put the playhead at {head_at(page):.2f}, not 0.3")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, device_scale_factor=2)
            if begin(page, scheme, panel=True):
                voice(page, scheme, "desk")
            page.context.close()
            page = DRIVE.page(
                browser,
                viewport={"width": 390, "height": 844},
                color_scheme=scheme,
                has_touch=True,
                is_mobile=True,
                device_scale_factor=2,
            )
            if begin(page, scheme, panel=False):
                voice(page, scheme, "phone")
                touch(page)
            page.context.close()
    return DRIVE.verdict("a voice message has a playhead to press, drag and step, a coarser wave, and a transcript that shows its wait and its failure")
raise SystemExit(main())
