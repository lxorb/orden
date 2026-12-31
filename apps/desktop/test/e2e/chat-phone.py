from __future__ import annotations
import json
import os
import sys
import threading
import time
from collections.abc import Callable
from typing import Any
import phone_kit
from chat_kit import Team
from phone_kit import adb

APP = "window.ordenApp"
SCREEN = "(document.querySelector('[data-chat-app]')?.dataset.chatApp ?? null)"
LIST = "[data-chat-pane=list]"
OPEN = "[data-chat-pane=chat]"
COMPOSER = f"{OPEN} .composer [role=textbox]"
SEND = f"{OPEN} .composer .send"
SHEET = "[data-message-sheet]"
MAIL = "[data-sign-in] input[type=email]"
DIGIT = "[data-sign-in] .digits input"
EMAIL = "emil@example.com"
BODIES = f"[...document.querySelectorAll('{OPEN} .message .body')].map((one) => one.textContent.trim())"
KEPT = f"JSON.stringify([{SCREEN}, {APP}.nav.chat])"
MARK = """(([selector, words]) => {
  for (const one of document.querySelectorAll('[data-drive]')) one.removeAttribute('data-drive')
  const found = [...document.querySelectorAll(selector)].find((one) => one.textContent.includes(words))
  found?.setAttribute('data-drive', '')
  found?.scrollIntoView({ block: 'center' })
  return !!found
})"""
MARKED = """(() => {
  const box = document.querySelector('[data-drive]').getBoundingClientRect()
  return [(box.left + 24) * devicePixelRatio, (box.top + Math.min(box.height / 2, 12)) * devicePixelRatio]
})()"""
NOTICE = "[data-own-notice]"
UNOPENED = f"document.querySelector('{NOTICE}')?.textContent.includes('Could not open Orden.')"
LINK = f"{OPEN} .composer .orden-link[data-note]"
WRITES = f"(document.querySelector({json.dumps(COMPOSER)}).focus(), document.execCommand('insertText', false, 'See [[Trip plans]] first'))"
CLEARS = f"(document.querySelector({json.dumps(COMPOSER)}).focus(), document.execCommand('selectAll'), document.execCommand('delete'))"
FOLLOWS = """((selector) => {
  const link = document.querySelector(selector)
  const { x, y, width, height } = link.getBoundingClientRect()
  link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true, clientX: x + width / 2, clientY: y + height / 2 }))
})"""
LINES = 300
PHONE = phone_kit.Phone(__file__, "chat", ready=f"!!{APP} && !!{APP}.chats")
TEAM = Team(PHONE.drive)
CHATS: dict[str, str] = {}
SAID: dict[str, str] = {}
FEEDING: list[threading.Thread] = []
def shows(expression: str, what: str, patience: float = 30) -> None:
    PHONE.page.wait_for(expression, what, patience)
def there(selector: str, what: str = "") -> None:
    shows(f"!!document.querySelector({json.dumps(selector)})", what or f"{selector} on screen")
def gone(selector: str, what: str = "") -> None:
    shows(f"!document.querySelector({json.dumps(selector)})", what or f"{selector} to go")
def screen_is(name: str, what: str) -> None:
    shows(f"{SCREEN} === {json.dumps(name)}", what)
def mark(selector: str, words: str) -> list[int]:
    shows(f"{MARK}({json.dumps([selector, words])})", f"{words!r} in {selector}")
    time.sleep(0.6)
    return [int(one) for one in PHONE.page.evaluate(MARKED)]
def press(selector: str, words: str) -> None:
    mark(selector, words)
    PHONE.page.press("[data-drive]")
def hold(words: str) -> None:
    PHONE.page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    across, down = mark(f"{OPEN} .message .body", words)
    adb("shell", "input", "swipe", *(str(one) for one in (across, down, across, down)), "900")
    there(SHEET, f"the sheet of the message held ({words!r})")
    time.sleep(1)
def types(words: str, into: str) -> None:
    PHONE.page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    PHONE.page.press(into)
    if phone_kit.keys_come(15) is None:
        raise SystemExit(f"the keyboard never came up over {into}")
    adb("shell", "input", "text", words.replace(" ", "%s"))
def seed(worker: Any) -> None:
    TEAM.start(worker)
    CHATS.update(Talk=TEAM.chat("Talk"), Long=TEAM.chat("Long"))
    SAID["draft"] = TEAM.says("Lucile", CHATS["Talk"], "The draft is up")
    TEAM.says("Lucile", CHATS["Talk"], "Buy followers now")
    FEEDING.append(threading.Thread(target=feed, daemon=True))
    FEEDING[0].start()
def feed() -> None:
    for at in range(LINES):
        TEAM.says(("Emil", "Lucile")[at % 2], CHATS["Long"], f"Line {at + 1} of a long talk")
        time.sleep(0.55)
def signs_in() -> None:
    page, worker = PHONE.page, TEAM.worker
    there(MAIL, "the first screen")
    time.sleep(2)
    PHONE.look("first screen")
    already = len(worker.written())
    types(EMAIL, MAIL)
    shows(f"document.querySelector({json.dumps(MAIL)})?.value === {json.dumps(EMAIL)}", "the email typed")
    PHONE.above_keys("email", MAIL, ["[data-sign-in] .go"])
    adb("shell", "input", "keyevent", "66")
    code = worker.waits_for_mail(EMAIL, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
    there(DIGIT, "the code boxes")
    time.sleep(1)
    types(code, DIGIT)
    screen_is("list", "the chat list after the code")
    again()
    page.evaluate(f"{APP}.nav.show({json.dumps(TEAM.space)})")
    mark(f"{LIST} .entry", "Talk")
def registers_push() -> None:
    if not os.environ.get("ORDEN_PHONE_FIREBASE"):
        PHONE.say("this build carries no Firebase project, so it asks Firebase for no push token")
        return
    asked = "select app from push_targets where kind = 'fcm' and length(token) > 0"
    TEAM.until(lambda: [one["app"] for one in TEAM.worker.query(asked)] == ["chat"], "the phone's push token", 120)
def opens(name: str = "Talk") -> None:
    press(f"{LIST} .entry", name)
    screen_is("chat", f"{name} to open")
    shows(f"{BODIES}.length > 0", f"the messages of {name}")
    time.sleep(1)
def closes() -> None:
    PHONE.back()
    screen_is("list", "Back to the list")
def lists() -> None:
    PHONE.look("list")
    PHONE.page.press("[data-phone-you]")
    there("[data-chat-settings]")
    time.sleep(1)
    PHONE.look("settings")
    PHONE.back()
    gone("[data-chat-settings]")
def talks() -> None:
    page, chat = PHONE.page, CHATS["Talk"]
    opens()
    PHONE.look("chat")
    types("Hello from the phone", COMPOSER)
    shows(f"document.querySelector({json.dumps(COMPOSER)}).textContent === 'Hello from the phone'", "the words typed")
    PHONE.above_keys("composer", COMPOSER, [SEND])
    page.press(SEND)
    shows(f"{BODIES}.includes('Hello from the phone')", "the message sent")
    TEAM.until(lambda: "Hello from the phone" in TEAM.bodies(chat), "the message on the account")
    types("Bring the tent", COMPOSER)
    shows(f"document.querySelector({json.dumps(COMPOSER)}).textContent === 'Bring the tent'", "the first line typed")
    adb("shell", "input", "keyevent", "66")
    adb("shell", "input", "text", "and%sthe%srope")
    shows(f"document.querySelector({json.dumps(COMPOSER)}).innerText.trim() === 'Bring the tent\\nand the rope'", "Return in the middle of a word making a new line")
    page.press(SEND)
    TEAM.until(lambda: "Bring the tent\nand the rope" in TEAM.bodies(chat), "the message of two lines on the account")
    shows(f"document.querySelector({json.dumps(COMPOSER)}).textContent === ''", "the composer empty once its message is sent")
    TEAM.says("Lucile", chat, "Heard while open")
    shows(f"{BODIES}.includes('Heard while open')", "a message from another phone", 15)
    hold("The draft is up")
    PHONE.look("message sheet")
    PHONE.back()
    gone(SHEET)
    hold("The draft is up")
    page.press("[data-message-reactions] button")
    gone(SHEET)
    TEAM.until(lambda: any(one.get("reactions") for one in TEAM.messages(chat)), "the reaction on the account")
    replies()
    closes()
def note_links() -> None:
    page = PHONE.page
    TEAM.says("Lucile", CHATS["Talk"], "The route is in [the plans](Trip%20plans.md), the rest in [[Packing list#Shoes]]")
    opens()
    for href, kind in (("Trip", "an address"), ("Packing", "a name")):
        link = f"{OPEN} .message .body a[href^={href}]"
        there(link, f"a message with a link to a note by {kind}")
        page.press(link)
        if PHONE.sees(UNOPENED, f"a press on a note linked by {kind} with no Orden on the phone saying so"):
            PHONE.look(f"note linked by {kind} that cannot open")
            gone(NOTICE)
    page.evaluate(WRITES)
    there(LINK, "a link to a note in the message being written")
    page.evaluate(f"{FOLLOWS}({json.dumps(LINK)})")
    PHONE.sees(UNOPENED, "Ctrl and a press on a note in the message being written saying so")
    page.evaluate(CLEARS)
    page.evaluate("document.activeElement?.blur()")
    phone_kit.keys_gone(8)
    closes()
def replies() -> None:
    for turn in range(3):
        across, down = mark(f"{OPEN} .message .body", "The draft is up")
        adb("shell", "input", "swipe", str(across), str(down), str(phone_kit.screen()[0] - 12), str(down), "500")
        try:
            shows("!!document.querySelector('[aria-label=Replies]')", "a swipe to the right opening the replies", 8)
            break
        except SystemExit:
            if turn == 2:
                raise
    PHONE.drive.check(phone_kit.keys_come(15) is not None, "a first reply opened without the keyboard")
    PHONE.back()
    PHONE.drive.check(phone_kit.keys_gone(15), "Back did not close the keyboard over the replies")
    there("[aria-label=Replies]", "the replies still open once the keyboard is gone")
    PHONE.back()
    gone("[aria-label=Replies]")
    screen_is("chat", "the chat still open under its replies")
def blocks() -> None:
    page, worker = PHONE.page, TEAM.worker
    opens()
    hold("Buy followers now")
    press(f"{SHEET} button", "Report")
    page.wait_for("!!document.querySelector('[data-sheet-prompt=choose]')", "the reasons to report")
    time.sleep(1)
    page.press("[data-sheet-option=spam]")
    there("[data-chat-told]", "the thanks for a report")
    reports = [(one["reason"], one["reported"]) for one in worker.query("select reason, reported from chat_reports")]
    PHONE.drive.check(reports == [("spam", TEAM.ids["Lucile"])], f"the account holds the reports {reports}")
    hold("Buy followers now")
    press(f"{SHEET} button", "Block Lucile")
    there("[data-sheet-prompt=confirm]")
    time.sleep(1)
    page.press("[data-sheet-confirm]")
    shows(f"!{BODIES}.includes('Buy followers now')", "Lucile's message hidden once blocked")
    closes()
    page.press("[data-phone-you]")
    there("[data-chat-settings]")
    time.sleep(1)
    press("[data-chat-settings] .orden-row", "Blocked people")
    there("[data-chat-blocked] [data-blocked]")
    time.sleep(1)
    press("[data-chat-blocked] button", "Unblock")
    gone("[data-chat-blocked] [data-blocked]")
    TEAM.until(lambda: not worker.query("select blocked from chat_blocks"), "the block off the account")
    PHONE.swipes_back("[data-pushed=blocked]", "a swipe to the right closing Blocked people")
    there("[data-chat-settings]", "Settings under Blocked people")
    PHONE.back()
    gone("[data-chat-settings]")
def from_outside() -> None:
    page, chat = PHONE.page, CHATS["Talk"]
    link = f"orden-chat://chat/{chat}?message={SAID['draft']}"
    PHONE.linked(link, f"{SCREEN} === 'chat' && {APP}.nav.chat === {json.dumps(chat)}", "its chat")
    shows(f"{BODIES}.includes('Buy followers now')", "Lucile's message back once unblocked")
    closes()
    words = "The route of the alpine huts"
    sent = ["-a", "android.intent.action.SEND", "-t", "text/plain", "--es", "android.intent.extra.TEXT", f"'{words}'"]
    adb("shell", "am", "start", "-W", *sent, "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
    there("[data-share-sheet]", "a share opening the share sheet")
    time.sleep(1)
    page.press(f"[data-share-space='{TEAM.space}']")
    page.press(f"[data-share-place='{chat}']")
    page.press("[data-share-save]")
    there("[data-share-told]", "a toast saying where the share went")
    page.press("[data-share-told] button")
    shows(f"{APP}.nav.chat === {json.dumps(chat)}", "Open on the toast opening the chat")
    TEAM.until(lambda: words in TEAM.bodies(chat), "the shared words in the chat")
    PHONE.drive.check(TEAM.bodies(chat).count(words) == 1, "the shared words went more than once")
def again() -> None:
    PHONE.page.wait_for(f"{SCREEN} !== null && {APP}.chats.ready", "the chats' store", 120)
def kept() -> Any:
    return PHONE.page.evaluate(KEPT)
def long_talk() -> None:
    FEEDING[0].join(300)
    opens("Long")
    shows(f"{BODIES}.filter((one) => one.startsWith('Line ')).length > 8", "a long chat", 60)
    time.sleep(2)
    PHONE.flung("a long chat")
    closes()
def opens_and_closes() -> None:
    PHONE.page.evaluate(f"{APP}.nav.open({json.dumps(CHATS['Talk'])}, {json.dumps(TEAM.space)})")
    shows(f"{BODIES}.length > 0", "the chat's messages")
    closes()
def steps(_worker: Any) -> None:
    done: list[Callable[[], None]] = [signs_in, registers_push, lists, talks, note_links, blocks, from_outside]
    for one in done:
        PHONE.say(f"=== {one.__name__} ===")
        one()
    PHONE.outlives_its_page()
    again()
    PHONE.steps_out(kept)
    long_talk()
    PHONE.starts()
    again()
    opens()
    PHONE.shaped("chat", kept, again)
    if phone_kit.NIGHT:
        adb("shell", "am", "start", "-W", "-n", f"{PHONE.package}/{phone_kit.ACTIVITY}")
        again()
        if PHONE.page.evaluate(SCREEN) == "chat":
            closes()
        PHONE.memory(opens_and_closes)
        PHONE.background(PHONE.asked)
    PHONE.released()
sys.exit(PHONE.run(steps, seed, "Orden Chat on an Android phone: signed in, talked, blocked, shared into, put away and back"))
