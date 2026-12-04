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
from phone_kit import HEADS  # noqa: E402
from playwright.sync_api import Browser, Page  # noqa: E402

DRIVE = Drive(__file__, served=False)
say, wrong = DRIVE.say, DRIVE.wrong
ORIGIN = harness.worker_origin()
OWNER = "emil@example.com"
COUNT = 30
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
APP = "window.ordenApp"
SEEN = """() => {
  const scrolled = [...document.querySelectorAll('*')].filter((one) => one.scrollTop > 0 && !/auto|scroll/.test(getComputedStyle(one).overflowY))
    .map((one) => [one.tagName.toLowerCase() + '.' + [...one.classList].filter((name) => !name.startsWith('svelte')).join('.'), one.scrollTop])
  const heads = [...document.querySelectorAll('[data-chat-pane=chat] header, [data-chat-pane=list] [data-phone-header]')]
    .map((one) => [one.className.replace(/svelte-\\S+/g, '').trim(), Math.round(one.getBoundingClientRect().top), Math.round(one.getBoundingClientRect().bottom)])
  return { size: [innerWidth, innerHeight], y: scrollY, scrolled, heads, app: document.querySelector('[data-chat-app]')?.dataset.chatApp }
}"""
REACH = """() => {
  const rows = [...document.querySelectorAll('[data-chat-pane=list] .entry')]
  const last = rows.at(-1)
  let box = last?.parentElement
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
  const bottom = last?.getBoundingClientRect().bottom ?? 0
  return { rows: rows.length, bottom: Math.round(bottom), high: innerHeight, scroller: box ? box.className : null }
}"""
def wait(page: Page, script: str, what: str, patience: float = 30) -> Any:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script)
        if answer:
            return answer
        page.wait_for_timeout(100)
    wrong(f"gave up waiting for {what}")
    return None
def seen(page: Page, name: str) -> None:
    page.wait_for_timeout(700)
    now = page.evaluate(SEEN)
    say(f"[{name}] {json.dumps(now)}")
    DRIVE.shot(page, name.replace(" ", "-"))
    if now["y"] or now["scrolled"]:
        wrong(f"[{name}] the page is scrolled: window {now['y']}, {now['scrolled']}")
    off = page.evaluate(HEADS)
    if off or not now["heads"]:
        wrong(f"[{name}] a header is off the screen: {off or 'none drawn'}")
def drive(browser: Browser, token: str, chats: list[str]) -> None:
    context = browser.new_context(
        viewport={"width": 360, "height": 640}, user_agent=PHONE_AGENT, has_touch=True, is_mobile=True, device_scale_factor=2
    )
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    wait(page, f"() => !!{APP} && {APP}.account.signedIn && {APP}.chats.ready", "the app", 60)
    wait(page, f"() => document.querySelectorAll('[data-chat-pane=list] .entry').length >= {COUNT}", "the list")
    for shape, size in (("upright", (360, 640)), ("turned", (640, 320))):
        page.set_viewport_size({"width": size[0], "height": size[1]})
        seen(page, f"list {shape}")
        reach = page.evaluate(REACH)
        say(f"[list {shape}] {reach}")
        if reach["bottom"] > reach["high"] and not reach["scroller"]:
            wrong(f"[list {shape}] the last chat ends at {reach['bottom']} on a {reach['high']} px screen and nothing scrolls to it")
    page.set_viewport_size({"width": 360, "height": 640})
    for at in (0, len(chats) - 1):
        page.evaluate(f"(chat) => {APP}.nav.open(chat)", chats[at])
        wait(page, "() => document.querySelector('[data-chat-app]')?.dataset.chatApp === 'chat'", "the chat to open")
        seen(page, f"chat {at} upright")
        page.set_viewport_size({"width": 640, "height": 320})
        seen(page, f"chat {at} turned")
        page.set_viewport_size({"width": 360, "height": 640})
        page.wait_for_timeout(400)
        page.evaluate(f"() => {APP}.nav.back()")
        wait(page, "() => document.querySelector('[data-chat-app]')?.dataset.chatApp === 'list'", "the list again")
    context.close()
def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account(OWNER)
        space = worker.request("/v1/spaces", token, {"name": "Team"})["space"]["id"]
        worker.chats_on(token, space)
        chats = []
        for at in range(COUNT):
            chat = worker.request("/v2/chats", token, {"space": space})["chat"]
            body = {"path": f"Chat {at:02d}.chat", "content": json.dumps({"v": 1, "chat": chat}) + "\n"}
            worker.request(f"/v1/spaces/{space}/notes", token, body)
            chats.append(chat)
        drive(browser, token, chats)
    return DRIVE.verdict("on a phone turned sideways the page stays put: every header is on the screen and every chat in reach")
sys.exit(main())
