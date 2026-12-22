import base64
import json
import os
import sys
import time
from typing import Any

os.environ["ORDEN_APP"] = "chat"
os.environ["TAURI_ENV_PLATFORM"] = "android"
os.environ["ORDEN_WORKER_DIST"] = "dist-chat-worker"
import harness  # noqa: E402
from harness import Drive  # noqa: E402
from phone_kit import PROBE  # noqa: E402
from playwright.sync_api import Browser, BrowserContext, Page  # noqa: E402

DRIVE = Drive(__file__, served=False)
say, wrong = DRIVE.say, DRIVE.wrong
ORIGIN = harness.worker_origin()
sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
OWNER, MEMBER = "emil@example.com", "lucile@example.com"
NAMES = {OWNER: "Emil", MEMBER: "Lucile"}
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
LIVE = 20
APP = "window.ordenApp"
ROWS = "() => [...document.querySelectorAll('[data-chat-pane=list] .orden-row .orden-row-name, [data-chat-pane=list] .orden-row .name')].map((one) => one.textContent.trim())"
LISTED = f"() => {APP}.chats.list.filter((one) => one.space === {APP}.nav.space).map((one) => one.name)"
UNCOVERED = """() => {
  const list = document.querySelector('[data-chat-pane=list]')
  if (!list) return null
  if (!list.closest('[inert]')) return 'it is not inert'
  for (let x = 4; x < innerWidth; x += 24)
    for (let y = 4; y < innerHeight; y += 24)
      if (list.contains(document.elementFromPoint(x, y))) return `a touch at ${x}, ${y} lands on it`
  return null
}"""
BODIES = "() => [...document.querySelectorAll('[data-chat-pane=chat] .message .body')].map((one) => one.textContent.trim())"
MENU = "() => [...document.querySelectorAll('[data-message-sheet] button')].map((one) => one.textContent.trim())"
HOLD = """(words) => {
  const body = [...document.querySelectorAll('[data-chat-pane=chat] .message .body')].find((one) => one.textContent.includes(words))
  const box = body.getBoundingClientRect()
  const at = new Touch({ identifier: 1, target: body, clientX: box.left + 24, clientY: box.top + 8 })
  body.dispatchEvent(new TouchEvent('touchstart', { touches: [at], changedTouches: [at], bubbles: true }))
  window.__held = [body, at]
}"""
LIFT = """() => {
  const [body, at] = window.__held
  body.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [at], bubbles: true, cancelable: true }))
}"""
SHAPES = ((390, 844), (360, 780), (600, 960), (900, 640), (1280, 800))
WIDE, READABLE = 600, 760
PANES = """() => {
  const box = (selector) => {
    const one = document.querySelector(selector)
    if (!one) return null
    const at = one.getBoundingClientRect()
    return [Math.round(at.left), Math.round(at.width), !!one.closest('[inert]')]
  }
  const widest = Math.max(0, ...[...document.querySelectorAll('[data-chat-pane=chat] .message .main')].map((one) => one.getBoundingClientRect().width))
  return { list: box('[data-chat-pane=list]'), chat: box('[data-chat-pane=chat]'), none: box('[data-chat-pane=none] [data-phone-empty]'), widest }
}"""
CUT = """() => {
  const rolls = (value) => value === 'auto' || value === 'scroll'
  const named = (one) => `${one.tagName.toLowerCase()} ${(one.getAttribute('aria-label') || one.placeholder || one.textContent || '').trim().slice(0, 30)}`
  const cut = []
  for (const one of document.querySelectorAll('input, textarea, select, button, a[href], [role=button]')) {
    const box = one.getBoundingClientRect()
    if (!box.width || !box.height || one.closest('[inert], [aria-hidden=true]') || getComputedStyle(one).visibility === 'hidden') continue
    let [left, top, right, bottom] = [0, 0, innerWidth, innerHeight]
    let scrolls = false
    for (let up = one.parentElement; up; up = up.parentElement) {
      const flow = getComputedStyle(up)
      if (rolls(flow.overflowX) || rolls(flow.overflowY)) scrolls = true
      if (scrolls || (flow.overflowX === 'visible' && flow.overflowY === 'visible')) continue
      const at = up.getBoundingClientRect()
      ;[left, top, right, bottom] = [Math.max(left, at.left), Math.max(top, at.top), Math.min(right, at.right), Math.min(bottom, at.bottom)]
    }
    if (scrolls) continue
    if (box.left < left - 1 || box.top < top - 1 || box.right > right + 1 || box.bottom > bottom + 1) cut.push(`${named(one)} is cut`)
  }
  const pen = document.createElement('canvas').getContext('2d')
  for (const field of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (field.value || !field.getBoundingClientRect().width || field.closest('[inert], [aria-hidden=true]')) continue
    const drawn = getComputedStyle(field)
    pen.font = `${drawn.fontStyle} ${drawn.fontWeight} ${drawn.fontSize} ${drawn.fontFamily}`
    const room = field.clientWidth - parseFloat(drawn.paddingLeft) - parseFloat(drawn.paddingRight)
    if (pen.measureText(field.placeholder).width > room + 1) cut.push(`the placeholder ${JSON.stringify(field.placeholder)} is cut`)
  }
  return cut
}"""
COUNT = 0
def post(body: str) -> dict[str, Any]:
    global COUNT  # noqa: PLW0603 - ids of this run
    COUNT += 2
    return {"kind": "post", "id": f"01CHAT{COUNT:020d}", "message": f"01CHAT{COUNT + 1:020d}", "body": body}
def wait(page: Page, script: str, what: str, arg: object = None, patience: float = LIVE) -> Any:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script, arg)
        if answer:
            return answer
        page.wait_for_timeout(100)
    wrong(f"gave up waiting for {what}")
    return None
def phone(browser: Browser, token: str) -> tuple[BrowserContext, Page]:
    context = browser.new_context(
        viewport={"width": 390, "height": 844}, user_agent=PHONE_AGENT, has_touch=True, is_mobile=True
    )
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("console", lambda message: say(f"console {message.type}: {message.text[:240]}") if message.type == "error" else None)
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.on("requestfailed", lambda request: "/assets/" in request.url and wrong(f"not loaded: {request.url}"))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    wait(page, f"() => !!{APP} && {APP}.account.signedIn", "the session", patience=40)
    wait(page, f"() => {APP}.chats.ready", "the chats' store", patience=40)
    return context, page
def said_in(worker: harness.Worker, token: str, chat: str) -> list[str]:
    page = worker.request(f"/v2/chats/{chat}/state", token)
    return [one["body"] for one in page.get("messages", [])]
def pinned_in(worker: harness.Worker, token: str, chat: str) -> list[str]:
    page = worker.request(f"/v2/chats/{chat}/state", token)
    return [one["body"] for one in page.get("messages", []) if one.get("pinned")]
def hold(page: Page, words: str) -> list[str]:
    page.evaluate(HOLD, words)
    rows = wait(page, MENU, f"the menu of the message held ({words!r})", patience=5) or []
    page.evaluate(LIFT)
    page.wait_for_timeout(300)
    return rows
BRIDGE = """
(share) => {
  const held = { shared: share, word: 'the frame', done: 0 }
  window.__android = held
  window.__ORDEN_SYSTEM__ = {
    insets: () => '{"top":24,"right":0,"bottom":48,"left":0}',
    askForTheFrame: () => window.__ordenFrame?.(held.word),
    bars: () => undefined,
    handed: () => '',
    shared: (said) => (said === held.word ? held.shared : ''),
    sharedBytes: (said, at, offset, length) => {
      if (said !== held.word || at !== 1) return ''
      const all = atob(held.picture ?? '')
      const cut = all.slice(offset, offset + length)
      return cut ? btoa(cut) : ''
    },
    sharedDone: (said) => {
      if (said !== held.word) return
      held.shared = ''
      held.done++
    },
  }
}
"""
PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=="
def shares(browser: Browser, worker: harness.Worker, token: str, team: str, chat: str) -> None:
    words = "Shared into the team chat"
    share = {
        "action": "android.intent.action.SEND",
        "subject": "",
        "items": [
            {"name": "", "mime": "text/plain", "size": 0, "text": words},
            {"name": "dot.png", "mime": "image/png", "size": len(base64.b64decode(PICTURE))},
        ],
    }
    for scheme in ("light", "dark"):
        context = browser.new_context(
            viewport={"width": 390, "height": 844},
            user_agent=PHONE_AGENT,
            has_touch=True,
            is_mobile=True,
            color_scheme=scheme,
        )
        context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
        context.add_init_script(f"({BRIDGE})({json.dumps(json.dumps(share))})")
        context.add_init_script(f"window.__android.picture = {json.dumps(PICTURE)}")
        page = context.new_page()
        page.on("pageerror", lambda error: wrong(f"page error: {error}"))
        page.goto(ORIGIN, wait_until="domcontentloaded")
        wait(page, f"() => !!{APP} && {APP}.chats.ready", "the chats' store", patience=40)
        wait(page, "() => !!document.querySelector('[data-share-sheet]')", "a share to open the share sheet")
        page.locator(f"[data-share-space='{team}']").tap()
        wait(page, f"() => !!document.querySelector('[data-share-place=\"{chat}\"]')", "Team's chat in the sheet")
        page.locator(f"[data-share-place='{chat}']").tap()
        page.wait_for_timeout(400)
        DRIVE.shot(page, f"share-sheet-{scheme}")
        if scheme == "dark":
            page.locator("[data-share-cancel]").tap()
            wait(page, "() => window.__android.done === 1", "Cancel to let the share go")
            context.close()
            continue
        page.locator("[data-share-save]").tap()
        wait(page, "() => !!document.querySelector('[data-share-told]')", "a toast saying the share was sent")
        until = time.monotonic() + LIVE
        while time.monotonic() < until and words not in said_in(worker, token, chat):
            time.sleep(0.3)
        if words not in said_in(worker, token, chat):
            wrong("the shared words never reached the chat")
        files = [one.get("files") for one in worker.request(f"/v2/chats/{chat}/state", token).get("messages", []) if one["body"] == words]
        if not files or not files[0] or not files[0][0].get("name", "").startswith("dot."):
            wrong(f"the shared picture did not go with the words: {files}")
        page.locator("[data-share-told] button").tap()
        wait(page, f"() => {APP}.nav.chat === {json.dumps(chat)}", "Open on the toast to open the chat")
        context.set_offline(True)
        offline = "Shared with no network"
        page.evaluate(
            """([words, size]) => {
                 window.__android.shared = JSON.stringify({ items: [
                   { name: '', mime: 'text/plain', size: 0, text: words },
                   { name: 'later.png', mime: 'image/png', size },
                 ] })
                 window.__ordenHanded()
               }""",
            [offline, len(base64.b64decode(PICTURE))],
        )
        wait(page, "() => !!document.querySelector('[data-share-sheet]')", "an offline share to open the sheet")
        page.wait_for_timeout(300)
        page.locator("[data-share-save]").tap()
        wait(page, "() => window.__android.done === 2", "the offline share to be taken")
        wait(page, "() => document.querySelector('[data-share-told]')?.textContent.includes('Waiting to send')", "a toast saying the share waits")
        context.set_offline(False)
        until = time.monotonic() + 40
        while time.monotonic() < until and offline not in said_in(worker, token, chat):
            time.sleep(0.5)
        carried = [one.get("files") or [] for one in worker.request(f"/v2/chats/{chat}/state", token).get("messages", []) if one["body"] == offline]
        if len(carried) != 1 or len(carried[0]) != 1:
            wrong(f"the picture shared offline did not go with its words: {carried}")
        if said_in(worker, token, chat).count(offline) != 1:
            wrong("words shared offline did not reach the chat once the network was back")
        else:
            say("a share goes to the chat chosen, with its picture, and offline once the network is back")
        context.close()
SCROLLED_UNDER = """
<style>
  body { margin: 0; font: 16px/20px sans-serif; }
  header { position: absolute; inset: 0 0 auto; height: 40px; padding-top: 20px; box-sizing: border-box; background: #fff; }
  section { position: absolute; inset: 40px 0 0; overflow-y: auto; }
  section p { margin: 0; width: 120px; }
  .over { position: absolute; top: 300px; left: 0; }
  .under { position: absolute; top: 306px; left: 60px; }
</style>
<header><span>Team talk</span></header>
<section><p>Hello from the phone</p><div style="height: 2000px"></div></section>
"""
def overlaps_seen(browser: Browser) -> None:
    context = browser.new_context(viewport={"width": 320, "height": 640})
    page = context.new_page()
    page.set_content(SCROLLED_UNDER)
    page.evaluate("() => { document.querySelector('section').scrollTop = 18 }")
    said = json.loads(page.evaluate(PROBE))["overlapping"]
    if said:
        wrong(f"the phone drives call a line scrolled under a header text on text: {said}")
    page.evaluate("() => document.body.insertAdjacentHTML('beforeend', '<span class=over>Overlap one</span><span class=under>Overlap two</span>')")
    said = json.loads(page.evaluate(PROBE))["overlapping"]
    if not any("Overlap one" in one and "Overlap two" in one for one in said):
        wrong(f"the phone drives miss text drawn over text: {said}")
    context.close()
def list_width(width: int) -> int:
    return round(min(400, max(280, width * 0.36)))
def whole(page: Page, name: str) -> None:
    cut = page.evaluate(CUT)
    if cut:
        wrong(f"at {name}: {cut}")
def link_over_settings(browser: Browser, token: str, team: str, chat: str) -> None:
    for width, height in ((390, 844), (1280, 800)):
        context = browser.new_context(
            viewport={"width": width, "height": height}, user_agent=PHONE_AGENT, has_touch=True, is_mobile=True
        )
        context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
        page = context.new_page()
        page.on("pageerror", lambda error: wrong(f"page error: {error}"))
        page.goto(ORIGIN, wait_until="domcontentloaded")
        wait(page, f"() => !!{APP} && {APP}.chats.ready", "the chats' store", patience=40)
        page.evaluate(f"(space) => {APP}.nav.show(space)", team)
        wait(page, "() => (document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Team talk')", "Team's chats")
        page.locator("[data-phone-you]").tap()
        wait(page, "() => !!document.querySelector('[data-chat-settings]')", f"Settings at {width}")
        page.wait_for_timeout(500)
        page.evaluate(f"(link) => {APP}.nav.follow(link, {APP}.chats.list)", f"orden-chat://chat/{chat}")
        wait(page, f"() => ({BODIES})().includes('The draft is up')", f"a link followed from Settings opening its chat at {width}")
        page.wait_for_timeout(600)
        seen = "() => { const box = document.querySelector('[data-chat-pane=chat]').getBoundingClientRect(); const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return !!at?.closest('[data-chat-pane=chat]') }"
        if not page.evaluate(seen):
            wrong(f"at {width} a link followed while Settings is open opens its chat under Settings, out of sight")
        if width >= WIDE and not page.evaluate("() => !!document.querySelector('[data-chat-settings]') && !document.querySelector('[data-chat-settings]').closest('[inert]')"):
            wrong(f"at {width} a chat opened beside Settings closed it")
        DRIVE.shot(page, f"link-over-settings-{width}")
        page.go_back()
        wait(page, f"() => {APP}.nav.chat === null", f"Back to close the linked chat at {width}")
        page.wait_for_timeout(600)
        if not page.evaluate("() => { const one = document.querySelector('[data-chat-settings]'); return !!one && !one.closest('[inert]') }"):
            wrong(f"at {width} Back from the linked chat did not show Settings again")
        page.go_back()
        wait(page, "() => !document.querySelector('[data-chat-settings]')", f"Back to close Settings at {width}")
        context.close()
    say("a link followed while Settings is open shows its chat on top, and Back goes to Settings, then to the list")
def widths(browser: Browser, token: str, team: str) -> None:
    for width, height in SHAPES:
        for scheme in ("light", "dark"):
            name = f"{width}-{scheme}"
            context = browser.new_context(
                viewport={"width": width, "height": height},
                user_agent=PHONE_AGENT,
                has_touch=True,
                is_mobile=True,
                color_scheme=scheme,
            )
            context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
            page = context.new_page()
            page.on("pageerror", lambda error: wrong(f"page error: {error}"))
            page.goto(ORIGIN, wait_until="domcontentloaded")
            wait(page, f"() => !!{APP} && {APP}.chats.ready", "the chats' store", patience=40)
            page.evaluate(f"(space) => {APP}.nav.show(space)", team)
            wait(page, "() => (document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Team talk')", f"Team's chats at {name}")
            page.wait_for_timeout(500)
            panes = page.evaluate(PANES)
            beside = width >= WIDE
            if beside and (panes["list"] is None or abs(panes["list"][1] - list_width(width)) > 1 or panes["none"] is None):
                wrong(f"at {name} the list is not {list_width(width)} px beside an empty chat pane: {panes}")
            if not beside and (panes["list"] is None or panes["list"][1] != width or panes["none"] is not None):
                wrong(f"at {name} the list does not fill the phone alone: {panes}")
            whole(page, f"{name} list")
            for one in harness.fields_fill(page, "[data-chat-pane=list] .find input"):
                wrong(f"{name} list: {one}")
            DRIVE.shot(page, f"wide-{name}-1-list")
            page.locator("[data-chat-pane=list]").get_by_text("Team talk", exact=True).first.tap()
            wait(page, f"() => ({BODIES})().includes('Reading it now')", f"the chat open at {name}")
            page.wait_for_timeout(600)
            panes = page.evaluate(PANES)
            if beside and (panes["list"] is None or panes["list"][2] or panes["chat"] is None or panes["chat"][0] < panes["list"][1]):
                wrong(f"at {name} the open chat does not sit beside a list still in reach: {panes}")
            if panes["widest"] > READABLE + 1:
                wrong(f"at {name} a message is {panes['widest']} px wide, wider than {READABLE} px to read")
            whole(page, f"{name} chat")
            DRIVE.shot(page, f"wide-{name}-2-chat")
            page.locator("[data-chat-pane=chat] [data-chat-members]").tap()
            wait(page, "() => !!document.querySelector('[data-chat-pane=chat] aside.members')", f"Members at {name}")
            page.wait_for_timeout(600)
            pushed = page.evaluate("() => !!document.querySelector('[data-pushed=deeper] aside.members')")
            roomy = panes["chat"] is not None and panes["chat"][1] >= 640
            if pushed == roomy:
                wrong(f"at {name} Members is {'pushed over' if pushed else 'beside'} a chat {panes['chat']} wide")
            if beside and page.evaluate("() => !!document.querySelector('[data-chat-pane=list]')?.closest('[inert]')"):
                wrong(f"at {name} Members took the list out of reach")
            whole(page, f"{name} members")
            DRIVE.shot(page, f"wide-{name}-3-members")
            if beside and width == 1280 and scheme == "light":
                page.locator("[data-chat-pane=chat] [data-chat-members]").tap()
                wait(page, "() => !document.querySelector('aside.members')", "Members to close")
                page.go_back()
                wait(page, "() => !!document.querySelector('[data-chat-pane=none] [data-phone-empty]')", "Back to close the chat beside the list")
                if page.evaluate("() => document.querySelector('[data-chat-app]')?.dataset.chatApp") != "list":
                    wrong("Back beside the list left the chat marked open")
            context.close()
    say("from 390 to 1280 px the list fills a phone, and beside it grows with the screen next to an empty pane, a chat and its members")
def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session() as browser:
        overlaps_seen(browser)
        worker.start()
        tokens = {email: worker.account(email) for email in NAMES}
        for email, name in NAMES.items():
            worker.request("/v1/me", tokens[email], {"name": name}, method="PATCH")
        spaces = {}
        for name in ("Team", "Home"):
            spaces[name] = worker.request("/v1/spaces", tokens[OWNER], {"name": name})["space"]["id"]
        worker.request(f"/v1/spaces/{spaces['Team']}/share/invite", tokens[OWNER], {"email": MEMBER, "role": "write"})
        link = worker.waits_for_mail(MEMBER, r"/join/([a-f0-9]+)", "Lucile's invitation").group(1)
        worker.request(f"/v1/join/{link}", tokens[MEMBER], {})
        chats = {}
        for space, name in (("Team", "Team talk"), ("Home", "Diary")):
            worker.chats_on(tokens[OWNER], spaces[space])
            chat = worker.request("/v2/chats", tokens[OWNER], {"space": spaces[space]})["chat"]
            worker.request(
                f"/v1/spaces/{spaces[space]}/notes",
                tokens[OWNER],
                {"path": f"{name}.chat", "content": json.dumps({"v": 1, "chat": chat}) + "\n"},
            )
            chats[name] = chat
        first = post("The draft is up")
        worker.request(f"/v2/chats/{chats['Team talk']}/events", tokens[MEMBER], {"events": [first]})
        say(f"Team holds {chats['Team talk']}, Home holds {chats['Diary']}")
        context, page = phone(browser, tokens[OWNER])
        carried = page.evaluate(f"() => Object.keys({APP}).sort()")
        if carried != ["account", "chats", "nav"]:
            wrong(f"this is not the Orden Chat build: its hooks are {carried}")
        if page.evaluate("() => !!document.querySelector('.tabs, .tab-strip, .sidebar, .cm-editor')"):
            wrong("the Chat app drew a workspace part before any chat was open")
        page.evaluate(f"(space) => {APP}.nav.show(space)", spaces["Team"])
        wait(page, f"() => ({LISTED})().includes('Team talk')", "Team's chat in the list")
        listed = page.evaluate(LISTED)
        if listed != ["Team talk"]:
            wrong(f"Team lists {listed}")
        shown = page.evaluate("() => document.querySelector('[data-chat-pane=list]')?.textContent ?? ''")
        if "Team talk" not in shown or "Diary" in shown:
            wrong(f"the list shows: {shown[:200]!r}")
        DRIVE.shot(page, "list")
        page.evaluate(f"(space) => {APP}.nav.show(space)", spaces["Home"])
        wait(page, f"() => ({LISTED})().includes('Diary')", "Home's chat in the list")
        shown = page.evaluate("() => document.querySelector('[data-chat-pane=list]')?.textContent ?? ''")
        if "Diary" not in shown or "Team talk" in shown:
            wrong(f"after switching space the list shows: {shown[:200]!r}")
        page.evaluate(f"(space) => {APP}.nav.show(space)", spaces["Team"])
        wait(page, "() => (document.querySelector('[data-chat-pane=list]')?.textContent ?? '').includes('Team talk')", "Team again")
        page.locator("[data-chat-pane=list]").get_by_text("Team talk", exact=True).first.tap()
        wait(page, "() => document.querySelector('[data-chat-app]')?.dataset.chatApp === 'chat'", "the chat to open")
        wait(page, f"() => ({BODIES})().includes('The draft is up')", "Lucile's earlier message")
        page.wait_for_timeout(600)
        left = page.evaluate(UNCOVERED)
        if left:
            wrong(f"on a phone the list is still reachable under the open chat: {left}")
        page.locator("[data-chat-pane=chat] .composer .cm-content").tap()
        page.keyboard.type("Hello from the phone", delay=8)
        page.keyboard.press("Enter")
        wait(page, f"() => ({BODIES})().includes('Hello from the phone')", "the message sent to show")
        until = time.monotonic() + LIVE
        while time.monotonic() < until and "Hello from the phone" not in said_in(worker, tokens[MEMBER], chats["Team talk"]):
            time.sleep(0.3)
        if "Hello from the phone" not in said_in(worker, tokens[MEMBER], chats["Team talk"]):
            wrong("the message never reached the account")
        worker.request(f"/v2/chats/{chats['Team talk']}/events", tokens[MEMBER], {"events": [post("Reading it now")]})
        wait(page, f"() => ({BODIES})().includes('Reading it now')", "Lucile's live message")
        DRIVE.shot(page, "chat")
        rows = hold(page, "Reading it now")
        if not {"Reply", "Copy text", "Pin message"} <= set(rows):
            wrong(f"holding a message offered {rows}")
        DRIVE.shot(page, "held")
        page.go_back()
        wait(page, "() => !document.querySelector('[data-sheet-menu]')", "Back to close the message's menu")
        if page.evaluate("() => document.querySelector('[data-chat-app]')?.dataset.chatApp") != "chat":
            wrong("Back left the chat while its message menu was open")
        if "Pin message" in hold(page, "Reading it now"):
            page.locator("[data-sheet-menu] button", has_text="Pin message").tap()
        wait(page, "() => !document.querySelector('[data-sheet-menu]')", "the menu to close once a row is chosen")
        until = time.monotonic() + LIVE
        while time.monotonic() < until and pinned_in(worker, tokens[MEMBER], chats["Team talk"]) != ["Reading it now"]:
            time.sleep(0.3)
        pinned = pinned_in(worker, tokens[MEMBER], chats["Team talk"])
        if pinned != ["Reading it now"]:
            wrong(f"Pin from the held message's menu pinned {pinned}")
        else:
            say("holding a message opens its menu, Back closes it, and Pin from it pins")
        context.set_offline(True)
        page.wait_for_timeout(300)
        if "The draft is up" not in page.evaluate(BODIES):
            wrong("offline, the messages already loaded went away")
        page.locator("[data-chat-pane=chat] .composer .cm-content").tap()
        page.keyboard.type("Written with no network", delay=8)
        page.keyboard.press("Enter")
        wait(page, f"() => ({BODIES})().includes('Written with no network')", "the offline message to show as waiting")
        if "Written with no network" in said_in(worker, tokens[MEMBER], chats["Team talk"]):
            wrong("a message written offline reached the account while offline")
        context.set_offline(False)
        until = time.monotonic() + 40
        while time.monotonic() < until and "Written with no network" not in said_in(worker, tokens[MEMBER], chats["Team talk"]):
            time.sleep(0.5)
        page.wait_for_timeout(3000)
        sent = said_in(worker, tokens[MEMBER], chats["Team talk"]).count("Written with no network")
        if sent != 1:
            wrong(f"the message written offline is on the account {sent} times")
        else:
            say("a message written offline went out once the network was back, once")
        page.go_back()
        wait(page, "() => document.querySelector('[data-chat-app]')?.dataset.chatApp === 'list'", "Back to show the list")
        opened = page.evaluate(
            f"([link]) => {APP}.nav.follow(link, {APP}.chats.list)",
            [f"orden-chat://chat/{chats['Diary']}?message={first['message']}"],
        )
        state = page.evaluate(f"() => [{APP}.nav.space, {APP}.nav.chat, {APP}.nav.message]")
        if not opened or state != [spaces["Home"], chats["Diary"], first["message"]]:
            wrong(f"a push link opened {state}")
        wait(page, "() => document.querySelector('[data-chat-app]')?.dataset.chatApp === 'chat'", "the linked chat to open")
        context.close()
        shares(browser, worker, tokens[OWNER], spaces["Team"], chats["Team talk"])
        widths(browser, tokens[OWNER], spaces["Team"])
        link_over_settings(browser, tokens[OWNER], spaces["Team"], chats["Team talk"])
    return DRIVE.verdict(
        "Orden Chat lists a space's chats, opens one, sends and hears live, opens a held message's menu, sends what was written offline once, and sends a share to the chat chosen"
    )
sys.exit(main())
