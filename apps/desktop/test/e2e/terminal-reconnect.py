from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
OPEN = """async () => {
  const ws = window.ordenApp.workspace
  const spec = JSON.stringify({ shell: 'ssh:pi', folder: null, key: 'reconnect' })
  await ws.openUnsaved('terminal', spec, 'pi', null, true)
  ws.showPanel(null)
  return ws.active?.kind
}"""
READY = """async () => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  return !!session?.term.element?.getElementsByClassName('xterm-screen')[0]?.getBoundingClientRect().width
}"""
FILL = """async () => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  const lines = Array.from({ length: 200 }, (_, at) => `${at + 1} the build wrote another file and went on to the next one`)
  await new Promise((done) => session.term.write(lines.join('\\r\\n'), done))
}"""
STATE = """async (name) => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  clearTimeout(session.retrying)
  session.offline = name === 'Reconnect'
  session.exited = name === 'Restart' ? 1 : null
  session.joining = name === 'Connecting…'
}"""
PRESSED = """async () => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  window.retried = 0
  session.retry = () => (window.retried += 1)
  session.term.focus()
}"""
LOOK = """async () => {
  const { sessionOf } = await window.ordenApp.terminals()
  const session = sessionOf(window.ordenApp.workspace.active)
  const all = [...document.querySelectorAll('.terminal')].filter((one) => one.contains(session.host))
  const place = all[0].getBoundingClientRect()
  const card = all[0].querySelector('.status')
  const button = card?.querySelector('button')
  const box = card?.getBoundingClientRect()
  const hit = button?.getBoundingClientRect()
  const veil = all[0].querySelector('.veil')
  const over = veil?.getBoundingClientRect()
  const whole = all[0].getBoundingClientRect()
  const buffer = session.term.buffer.active
  const from = buffer.viewportY
  session.term.scrollLines(-5)
  const scrolled = from - buffer.viewportY
  session.term.scrollToBottom()
  session.term.selectAll()
  const chosen = session.term.getSelection().length
  session.term.clearSelection()
  return box && {
    text: card.textContent.trim(),
    off: [(box.left + box.right - place.left - place.right) / 2, (box.top + box.bottom - place.top - place.bottom) / 2].map(Math.round),
    inside: box.left >= place.left && box.right <= place.right && box.top >= place.top && box.bottom <= place.bottom,
    covers: (box.width * box.height) / (place.width * place.height),
    onTop: !hit || button.contains(document.elementFromPoint((hit.left + hit.right) / 2, (hit.top + hit.bottom) / 2)),
    filled: !button || getComputedStyle(button).backgroundColor !== 'rgba(0, 0, 0, 0)',
    opacity: getComputedStyle(all[0].querySelector('.place')).opacity,
    blur: veil && (document.documentElement.hasAttribute('data-touch') || getComputedStyle(veil).backdropFilter.startsWith('blur(')),
    veiled: !!over && [over.left - whole.left, over.top - whole.top, over.right - whole.right, over.bottom - whole.bottom].every((one) => Math.abs(one) < 1),
    scrolled,
    chosen,
  }
}"""
def looked(page, name: str) -> None:
    for state in ("Reconnect", "Connecting…", "Restart"):
        page.evaluate(STATE, state)
        for scheme in ("light", "dark"):
            page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
            wait_for(page, f"() => window.ordenApp.theme.current === '{scheme}'", f"the {scheme} theme")
            page.wait_for_timeout(700)
            DRIVE.shot(page, f"{name}-{state.strip('…').lower()}-{scheme}")
        seen = page.evaluate(LOOK)
        say(f"[{name}] {state}: {seen}")
        keys = "" if state == "Connecting…" else "Ctrl+Enter"
        if keys:
            page.evaluate(PRESSED)
            page.keyboard.press("Control+Enter")
            if page.evaluate("() => window.retried") != 1:
                wrong(f"[{name}] Ctrl+Enter did not press {state}")
        if not seen or seen["text"] != state + keys:
            wrong(f"[{name}] the terminal does not say {state}: {seen}")
            continue
        if max(map(abs, seen["off"])) > 1 or not seen["inside"] or not seen["onTop"] or not seen["filled"]:
            wrong(f"[{name}] {state} is not a filled button in the middle of its terminal: {seen}")
        if seen["covers"] > 0.12 or seen["opacity"] != "1":
            wrong(f"[{name}] {state} hides the last screen: {seen}")
        if [bool(seen["blur"]), seen["veiled"]] != [state != "Restart"] * 2:
            wrong(f"[{name}] the screen behind {state} is {'blurred' if state == 'Restart' else 'not blurred'}: {seen}")
        if seen["scrolled"] != 5 or not seen["chosen"]:
            wrong(f"[{name}] the last screen does not scroll or select under {state}: {seen}")
def drive(browser: Browser) -> None:
    for name, width, height in (("wide", 1280, 820), ("split", 900, 600), ("phone", 390, 844)):
        page = DRIVE.page(browser, viewport={"width": width, "height": height})
        DRIVE.open(page)
        if name == "split":
            for along in ("row", "column"):
                page.evaluate(f"() => window.ordenApp.workspace.split('{along}')")
                page.wait_for_timeout(300)
        say(f"[{name}] opened a {page.evaluate(OPEN)}")
        wait_for(page, READY, "the terminal's screen")
        page.evaluate(FILL)
        looked(page, name)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "a terminal that lost its shell shows the way back in its middle"))
