from __future__ import annotations
import base64
import json
import os
from typing import Any

os.environ["ORDEN_APP"] = "chat"
os.environ["TAURI_ENV_PLATFORM"] = "android"
os.environ["ORDEN_WORKER_DIST"] = "dist-chat-worker"
import kit  # noqa: E402
from chat_kit import Team  # noqa: E402
from harness import Drive  # noqa: E402

DRIVE = Drive(__file__, served=False, warm=False)
TEAM = Team(DRIVE)
CHATS: dict[str, str] = {}
LIST = "[data-chat-pane=list]"
OPEN = "[data-chat-pane=chat]"
UNDER = """() => {
  const list = document.querySelector('[data-chat-pane=list]')
  for (let x = 4; x < innerWidth; x += 24)
    for (let y = 4; y < innerHeight; y += 24) if (list?.contains(document.elementFromPoint(x, y))) return true
  return false
}"""
BRIDGE = """(picture) => {
  const held = { shared: '', done: 0 }
  window.__android = held
  window.__ORDEN_SYSTEM__ = {
    insets: () => '{"top":24,"right":0,"bottom":48,"left":0}',
    askForTheFrame: () => window.__ordenFrame?.('the frame'),
    bars: () => undefined,
    handed: () => '',
    shared: () => held.shared,
    sharedBytes: (said, at, offset, length) => btoa(atob(picture).slice(offset, offset + length)),
    sharedDone: () => {
      held.shared = ''
      held.done++
    },
  }
}"""
PICTURE = kit.png(8, 8)
def start() -> None:
    TEAM.start()
    CHATS["Home"] = TEAM.room("Home")
    CHATS["Diary"] = TEAM.chat("Diary", CHATS["Home"])
    for name in ("Talk", "Shares", *(f"Room {at:02d}" for at in range(16))):
        CHATS[name] = TEAM.chat(name)
    TEAM.says("Lucile", CHATS["Talk"], "The draft is up")
def phone(browser: Any, script: str = "") -> Any:
    page = DRIVE.page(browser, **kit.PHONE)
    page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(TEAM.tokens['Emil'])}); {script}")
    page.goto(TEAM.worker.origin, wait_until="domcontentloaded")
    DRIVE.wait_for(page, "window.ordenApp?.account.signedIn && window.ordenApp.chats.ready", "the chats", 60)
    page.evaluate("(space) => window.ordenApp.nav.show(space)", TEAM.space)
    return page
def row(page: Any, name: str) -> Any:
    return page.locator(f"{LIST} .entry", has_text=name)
def said(page: Any, words: str) -> Any:
    return page.locator(f"{OPEN} .message .body", has_text=words)
def write(page: Any, words: str) -> None:
    page.locator(f"{OPEN} .composer [role=textbox]").tap()
    page.keyboard.type(words)
    page.locator(f"{OPEN} .composer .send").tap()
    said(page, words).wait_for()
def hold(page: Any, words: str) -> None:
    box = said(page, words).bounding_box()
    touch = page.context.new_cdp_session(page)
    at = [{"x": box["x"] + 24, "y": box["y"] + 8}]
    touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": at})
    page.locator("[data-message-sheet]").wait_for()
    touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.locator("[data-message-sheet] button", has_text="Reply").wait_for()
def once(chat: str, words: str) -> None:
    TEAM.until(lambda: words in TEAM.bodies(chat, "Lucile"), f"{words!r} on the account")
    DRIVE.check(TEAM.bodies(chat).count(words) == 1, f"{words!r} went more than once")
@DRIVE.part(bare=True)
def talk(browser: Any) -> None:
    chat = CHATS["Talk"]
    page = phone(browser)
    row(page, "Talk").wait_for()
    DRIVE.check(not row(page, "Diary").count(), "Team lists a chat of another space")
    row(page, "Talk").tap()
    said(page, "The draft is up").wait_for()
    DRIVE.wait_for(page, f"!({UNDER})()", "the open chat to cover the list")
    write(page, "Hello from the phone")
    once(chat, "Hello from the phone")
    TEAM.says("Lucile", chat, "Reading it now")
    said(page, "Reading it now").wait_for()
    hold(page, "Reading it now")
    page.go_back()
    page.locator("[data-message-sheet]").wait_for(state="detached")
    said(page, "Reading it now").wait_for()
    hold(page, "Reading it now")
    page.locator("[data-message-sheet] button", has_text="Pin message").tap()
    TEAM.until(lambda: [one["body"] for one in TEAM.messages(chat) if one.get("pinned")] == ["Reading it now"], "the pin")
    page.context.set_offline(True)
    write(page, "Written with no network")
    said(page, "The draft is up").wait_for()
    DRIVE.check("Written with no network" not in TEAM.bodies(chat), "a message left while offline")
    page.context.set_offline(False)
    once(chat, "Written with no network")
    page.go_back()
    page.locator("[data-chat-app=list]").wait_for()
    link = f"orden-chat://chat/{CHATS['Diary']}"
    page.evaluate("(link) => window.ordenApp.nav.follow(link, window.ordenApp.chats.list)", link)
    page.locator("[data-chat-app=chat]").wait_for()
    page.locator(f"{OPEN} header", has_text="Diary").wait_for()
@DRIVE.part(bare=True)
def turned(browser: Any) -> None:
    page = phone(browser)
    row(page, "Talk").wait_for()
    page.set_viewport_size({"width": 844, "height": 390})
    row(page, "Talk").tap()
    said(page, "The draft is up").wait_for()
    for part in ("header", ".composer [role=textbox]"):
        inside = f"""(() => {{ const box = document.querySelector("{OPEN} {part}")?.getBoundingClientRect()
          return !!box && box.top >= 0 && box.bottom <= innerHeight && box.right <= innerWidth }})()"""
        DRIVE.wait_for(page, inside, f"the chat's {part} on the screen of a turned phone")
    page.set_viewport_size({"width": 390, "height": 844})
    page.go_back()
    page.locator("[data-chat-app=list]").wait_for()
    page.set_viewport_size({"width": 580, "height": 320})
    last = page.locator(f"{LIST} .entry").last
    last.scroll_into_view_if_needed()
    last.tap()
    page.locator("[data-chat-app=chat]").wait_for()
@DRIVE.part(bare=True)
def shared(browser: Any) -> None:
    chat = CHATS["Shares"]
    page = phone(browser, f"({BRIDGE})({json.dumps(base64.b64encode(PICTURE).decode())})")
    for words, offline in (("Shared into the team", False), ("Shared with no network", True)):
        page.context.set_offline(offline)
        items = [
            {"name": "", "mime": "text/plain", "size": 0, "text": words},
            {"name": "dot.png", "mime": "image/png", "size": len(PICTURE)},
        ]
        page.evaluate(
            "(share) => { window.__android.shared = share; window.__ordenHanded() }",
            json.dumps({"action": "android.intent.action.SEND", "subject": "", "items": items}),
        )
        page.locator("[data-share-sheet]").wait_for()
        if not offline:
            page.locator(f"[data-share-space='{TEAM.space}']").tap()
            page.locator(f"[data-share-place='{chat}']").tap()
        page.locator("[data-share-save]").tap()
        told = page.locator("[data-share-told]", has_text="Waiting to send" if offline else "Shares")
        told.wait_for()
        if offline:
            DRIVE.check(words not in TEAM.bodies(chat), "a share left while offline")
            page.context.set_offline(False)
        else:
            told.locator("button").tap()
            page.locator("[data-chat-app=chat]").wait_for()
        once(chat, words)
        files = [len(one.get("files") or []) for one in TEAM.messages(chat) if one["body"] == words]
        DRIVE.check(files == [1], f"the picture shared with {words!r} did not go with it: {files}")
raise SystemExit(DRIVE.play("Orden Chat on a phone: chats of one space, live and offline, held messages and shares", start))
