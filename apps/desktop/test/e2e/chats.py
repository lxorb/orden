from __future__ import annotations
import json
from typing import Any
import kit
from chat_kit import Team
from harness import Drive, lose

DRIVE = Drive(__file__, served=False, warm=False)
TEAM = Team(DRIVE)
FIELD = ".chat-tab .main .composer [role=textbox]"
ENTRY = ".chats .entry"
BOX = "document.querySelector('.chat-tab .main .scroller')"
AT_END = f"{BOX}.scrollHeight - {BOX}.scrollTop - {BOX}.clientHeight < 12"
AWAKE = [
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
]
def listed(page: Any, space: str = "") -> None:
    TEAM.shows(page, space)
    shut = page.get_by_role("button", name="Show left sidebar", exact=True)
    if shut.count():
        shut.click()
    page.get_by_role("tab", name="Chats", exact=True).click(timeout=60_000)
    page.locator(".chats .find input").wait_for()
def desk(browser: Any, who: str, chat: str = "", space: str = "", **options: Any) -> Any:
    page = TEAM.page(browser, who, **kit.DESK, **options)
    listed(page, space)
    if chat:
        opened(page, chat)
    return page
def opened(page: Any, chat: str) -> None:
    page.locator(ENTRY, has_text=chat).click(timeout=60_000)
    page.locator(".chat-tab .main .scroller").wait_for()
def row(page: Any, words: str) -> Any:
    return page.locator(".chat-tab .main .message", has=page.locator(".body", has_text=words)).first
def write(page: Any, words: str, where: str = FIELD) -> None:
    page.locator(where).click()
    page.keyboard.type(words)
    page.keyboard.press("Enter")
def menu(page: Any, *path: str) -> None:
    for one in path:
        page.get_by_role("menuitem", name=one).last.click()
def adds(page: Any, *path: str) -> None:
    page.locator(".chat-tab .main .composer .tool[aria-label='Add']").click()
    opened = page.locator(".orden-layer.menu")
    opened.wait_for()
    page.wait_for_function("() => document.getAnimations().every((one) => one.playState !== 'running')")
    field, over = page.locator(".chat-tab .main .composer .orden-field").bounding_box(), opened.bounding_box()
    DRIVE.check(over["y"] + over["height"] <= field["y"], f"the menu of Add covers its field: {over} over {field}")
    menu(page, *path)
@DRIVE.part(bare=True)
def live(browser: Any) -> None:
    emil = desk(browser, "Emil")
    emil.locator(".chats .orden-section button[aria-label='New chat']").click()
    name = emil.locator(".chats input[aria-label='New chat']")
    name.fill("Talk")
    name.press("Enter")
    opened(emil, "Talk")
    lucile = desk(browser, "Lucile", "Talk", errors=False)
    mia = desk(browser, "Mia", "Talk")
    write(emil, "Hello **team**, the draft is up")
    row(lucile, "Hello team, the draft is up").locator("strong", has_text="team").wait_for()
    row(mia, "Hello team, the draft is up").wait_for()
    row(lucile, "Hello team").hover()
    lucile.locator(".chat-tab [role=toolbar] button[aria-label='Reply']").click()
    write(lucile, "Reading it tonight", ".chat-tab .replies .composer [role=textbox]")
    row(emil, "Hello team").locator(".replies .count", has_text="1 reply").wait_for()
    row(lucile, "Hello team").hover()
    emoji = lucile.locator(".chat-tab [role=toolbar] button.emoji").first
    picked = emoji.inner_text().strip()
    emoji.click()
    row(emil, "Hello team").locator(".reactions button", has_text=picked).wait_for()
    emil.locator(FIELD).click()
    emil.keyboard.press("ArrowUp")
    emil.locator(".chat-tab .main .message.editing").wait_for()
    emil.keyboard.press("Control+a")
    emil.keyboard.type("Hello team, the second draft is up")
    emil.keyboard.press("Enter")
    row(lucile, "the second draft").locator(".edited").wait_for()
    write(emil, "this one was a mistake")
    row(lucile, "a mistake").wait_for()
    row(emil, "a mistake").click(button="right")
    menu(emil, "Delete message")
    row(lucile, "a mistake").wait_for(state="detached")
    row(mia, "a mistake").wait_for(state="detached")
    lucile.evaluate("() => window.ordenApp.workspace.closeActive()")
    write(emil, "@Lucile could you look at the figures")
    lucile.locator(f"{ENTRY}.unread", has_text="Talk").filter(has_text="1").wait_for()
    opened(lucile, "Talk")
    row(lucile, "look at the figures").wait_for()
    lucile.bring_to_front()
    lucile.locator(f"{ENTRY}.unread", has_text="Talk").wait_for(state="detached")
    lucile.context.set_offline(True)
    write(lucile, "Sent while offline")
    lucile.locator(".chat-tab .main .message.pending", has_text="Sent while offline").wait_for()
    chat = str(TEAM.ask("/v2/chats")["chats"][0]["id"])
    DRIVE.check("Sent while offline" not in TEAM.bodies(chat), "a message left while offline")
    lucile.context.set_offline(False)
    row(emil, "Sent while offline").wait_for(timeout=60_000)
    lucile.locator(".chat-tab .main .message.pending").wait_for(state="detached")
    drawn = [page.locator(".chat-tab .main .message .body", has_text="Sent while offline").count() for page in (emil, lucile)]
    DRIVE.check(drawn == [1, 1] and TEAM.bodies(chat).count("Sent while offline") == 1, f"sent offline, it is there {drawn} times")
    row(mia, "Hello team").hover()
    offered = mia.locator(".chat-tab .main .composer, .chat-tab [role=toolbar] button[aria-label='Reply']").count()
    DRIVE.check(not offered, "somebody who may only read is offered to write")
    DRIVE.check("refused" in TEAM.post("Mia", chat, "let me in"), "the account took a post of somebody who may only read")
@DRIVE.part(bare=True)
def found(browser: Any) -> None:
    chat = TEAM.chat("Plans")
    TEAM.note("Draft.md", "# Draft\n\nThe figures go in on Friday.\n")
    TEAM.says("Lucile", chat, "could you look at the figures")
    for at in range(6):
        TEAM.says("Lucile", chat, "\n\n".join(f"Line {line} of {at}" for line in range(24)))
    page = desk(browser, "Emil", "Plans")
    page.locator(".chats .find input").fill("figures")
    page.locator(".chats .orden-row:not(.entry)", has_text="look at the figures").first.click()
    page.locator(".chat-tab .message.flash", has_text="look at the figures").wait_for()
    page.locator(".chat-tab .message.flash").wait_for(state="detached")
    page.locator(".chats .find input").fill("")
    write(page, "Seen")
    row(page, "Seen").wait_for()
    DRIVE.wait_for(page, AT_END, "one's own message to bring the end in sight")
    more = TEAM.says("Lucile", chat, "One more from me")
    row(page, "One more from me").wait_for()
    DRIVE.wait_for(page, AT_END, "a new message to be followed at the end")
    TEAM.says("Emil", chat, "Only the heron knows", parent=more)
    page.locator(".chats .find input").fill("heron")
    page.locator(".chats .orden-row:not(.entry)", has_text="Only the heron").first.click()
    page.locator(".chat-tab .replies .message.flash", has_text="Only the heron").wait_for()
    TEAM.says("Lucile", chat, "Said after the jump")
    row(page, "Said after the jump").wait_for()
    DRIVE.wait_for(page, AT_END, "a message after the jump into the replies to be followed at the end")
    page.locator(".chat-tab .replies button[aria-label=Close]").click()
    page.locator(".chats .find input").fill("figures")
    page.locator(".chats .orden-row:not(.entry)", has_text="look at the figures").first.click()
    row(page, "look at the figures").click(button="right")
    menu(page, "Add as task")
    page.locator("[role=dialog] input").first.wait_for()
    page.keyboard.press("Enter")
    link = DRIVE.wait_for(
        page,
        "async () => (await window.ordenApp.tasks()).todos.todos.find((one) => one.title.includes('look at the figures'))"
        "?.description.match(/orden:..chat[^)\\s]*/)?.[0]",
        "the message as a task, with its link",
    )
    page.keyboard.press("Escape")
    page.locator("[role=dialog]").wait_for(state="detached")
    page.evaluate("() => window.ordenApp.workspace.closeActive()")
    page.evaluate("async (link) => (await window.ordenApp.chats()).openChatLink(link)", link)
    page.locator(".chat-tab .message.flash", has_text="look at the figures").wait_for()
    drawn = page.locator(".chat-tab .main .message")
    in_sight = drawn.count()
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.locator(".row[data-path$='Draft.md']").first.click()
    page.locator(".cm-content", has_text="Friday").wait_for()
    page.keyboard.press("Control+Shift+P")
    page.keyboard.type("Send to chat")
    page.locator("#orden-palette-list .orden-row", has_text="Send to chat").first.click()
    page.locator("[role=dialog] input[placeholder='Chat']").fill("Plans")
    DRIVE.check(0 < drawn.count() <= in_sight, f"a chat behind another tab drew {drawn.count()} messages, {in_sight} in sight")
    page.locator("[role=dialog] .found-row", has_text="Plans").click()
    page.locator(FIELD, has_text="Draft").wait_for()
    page.locator(FIELD).press("Enter")
    TEAM.until(lambda: any(one.strip() == "[[Draft]]" for one in TEAM.bodies(chat)), "the note's link in the chat")
@DRIVE.part(bare=True)
def sent(browser: Any) -> None:
    chat = TEAM.chat("Files")
    emil, lucile = (desk(browser, who, "Files") for who in ("Emil", "Lucile"))
    with emil.expect_file_chooser() as chooser:
        adds(emil, "Upload a file")
    chooser.value.set_files({"name": "heron.png", "mimeType": "image/png", "buffer": kit.png(400, 300)})
    emil.locator(".chat-tab .main .composer .send:enabled").click()
    lucile.locator(".chat-tab .main .message .one.orden-picture").click()
    DRIVE.wait_for(lucile, "document.querySelector('.lightbox img')?.naturalWidth > 0", "the picture sent, opened large")
    lucile.keyboard.press("Escape")
    lucile.locator(".lightbox").wait_for(state="detached")
    adds(emil, "Create poll")
    emil.locator("input[aria-label=Question]").fill("Where do we meet?")
    for at, answer in enumerate(("Library", "Mensa")):
        emil.locator("input[aria-label=Answer]").nth(at).fill(answer)
    emil.locator("button.send", has_text="Send").click()
    poll = ".chat-tab .message .poll"
    lucile.locator(f"{poll} .answer", has_text="Library").click()
    lucile.locator(f"{poll} .is-mine input:checked").wait_for()
    emil.locator(f"{poll} .voted", has_text="1 voter").wait_for()
    emil.locator(f"{poll} .answer", has_text="Mensa").click()
    lucile.locator(f"{poll} .answer", has_text="Library").locator(".share", has_text="50%").wait_for()
    DRIVE.check(not lucile.locator(f"{poll} .end").count(), "somebody else is offered to end the poll")
    emil.locator(f"{poll} .end").click()
    lucile.locator(poll, has_text="Ended").wait_for()
    emil.locator(FIELD).click()
    emil.keyboard.type("Standup at ten")
    adds(emil, "Schedule message", "Tomorrow at")
    emil.locator(".chat-tab .composer .waiting", has_text="1").wait_for()
    DRIVE.check("Standup at ten" not in TEAM.bodies(chat), "a scheduled message went at once")
    emil.locator(".chat-tab .composer .waiting").click()
    menu(emil, "Standup at ten", "Send now")
    row(lucile, "Standup at ten").wait_for()
    emil.locator(".chat-tab .composer .waiting").wait_for(state="detached")
    DRIVE.check(TEAM.bodies(chat).count("Standup at ten") == 1, "the scheduled message went more than once")
@DRIVE.part(bare=True)
def sorted_away(browser: Any) -> None:
    chat = TEAM.chat("Doomed")
    TEAM.chat("Diary", TEAM.room("Home"))
    TEAM.says("Emil", chat, "words worth asking about")
    emil, lucile = desk(browser, "Emil"), desk(browser, "Lucile")
    for page in (emil, lucile):
        page.locator(ENTRY, has_text="Doomed").wait_for(timeout=60_000)
    DRIVE.check(not emil.locator(ENTRY, has_text="Diary").count(), "the list holds a chat of another space")
    emil.locator(".chats .list").click(button="right", position={"x": 120, "y": 5})
    menu(emil, "New category")
    emil.get_by_label("New category").fill("Projects")
    emil.get_by_label("New category").press("Enter")
    emil.locator(ENTRY, has_text="Doomed").drag_to(emil.locator(".chats .head .fold", has_text="Projects"))
    lucile.locator(".chats .group", has_text="Projects").locator(".entry", has_text="Doomed").wait_for()
    for answer in ("Cancel", "Delete"):
        emil.locator(ENTRY, has_text="Doomed").click(button="right")
        menu(emil, "Delete")
        dialog = emil.get_by_role("dialog", name="Delete Doomed?")
        dialog.get_by_role("button", name=answer).click()
        dialog.wait_for(state="detached")
        if answer == "Cancel":
            DRIVE.check(emil.locator(ENTRY, has_text="Doomed").count(), "Cancel deleted the chat")
    for page in (emil, lucile):
        page.locator(ENTRY, has_text="Doomed").wait_for(state="detached", timeout=60_000)
    TEAM.until(lambda: chat not in [one["id"] for one in TEAM.ask("/v2/chats", "Lucile")["chats"]], "the account to let the chat go")
    lucile.reload()
    DRIVE.ready(lucile)
    listed(lucile)
    lucile.locator(".chats .head .name", has_text="Projects").wait_for(timeout=60_000)
    DRIVE.check(not lucile.locator(ENTRY, has_text="Doomed").count(), "the deleted chat came back after a reload")
@DRIVE.part(bare=True)
def linked(browser: Any) -> None:
    TEAM.note("Before.md", "# Before\n")
    TEAM.note("Sketch.pages", '{"nodes":[],"edges":[],"orden":{"version":1,"pages":[]}}')
    TEAM.says("Emil", TEAM.chat("Links"), "[[After]] and [[Before]] and [[Sketch.pages]]")
    lucile = desk(browser, "Lucile", "Links")
    said = row(lucile, "After and Before")
    said.locator(".body a", has_text="Before").wait_for()
    TEAM.note("After.md", "# After\n\nIt came after the message.\n")
    said.locator(".card", has_text="It came after the message").wait_for()
    lucile.reload()
    DRIVE.ready(lucile)
    listed(lucile)
    if not lucile.locator(".chat-tab .main .scroller").count():
        opened(lucile, "Links")
    for name in ("Before", "Sketch"):
        said.locator(".body a", has_text=name).wait_for()
@DRIVE.part(bare=True)
def named_in_a_note(browser: Any) -> None:
    gone = "[@Old Friend](orden://person/gone)"
    mia, me = (f"[@{who}](orden://person/{TEAM.ids[who][5:]})" for who in ("Mia", "Emil"))
    TEAM.note("Crew.md", f"Led by {mia}\n")
    TEAM.note("Plan.md", f"# Plan\n\nWith {gone} and \n\nAsked[^1]\n\n| who |\n| --- |\n| {mia} |\n\n![[Crew]]\n\n[^1]: By {me}\n")
    emil = TEAM.page(browser, "Emil", **kit.DESK)
    TEAM.shows(emil)
    DRIVE.open_note(emil, "Plan")
    emil.evaluate("""() => {
      const at = orden.state.doc.toString().indexOf(' and ') + 5
      orden.dispatch({ selection: { anchor: at } })
      orden.focus()
    }""")
    emil.keyboard.type("@")
    rows = emil.locator(".cm-tooltip-autocomplete li")
    rows.nth(2).wait_for()
    DRIVE.check(rows.locator(".avatar").count() == 3, "a person is offered without a face")
    emil.keyboard.type("luc")
    DRIVE.waited(emil, "document.querySelectorAll('.cm-tooltip-autocomplete li').length === 1", "only Lucile to be offered")
    rows.first.click()
    written = f"[@Lucile](orden://person/{TEAM.ids['Lucile'][5:]})"
    DRIVE.waited(emil, f"orden.state.doc.toString().includes({json.dumps(written)})", "Lucile to be written")
    card = emil.locator(".card[role=dialog]")
    for where, name in ((".cm-line", "Lucile"), ("td", "Mia"), (".orden-embed-body", "Mia"), (".orden-footnote-preview", "Emil")):
        if where == ".orden-footnote-preview":
            emil.locator("#write .cm-line .orden-footnote-number").first.hover()
        there = emil.locator(f"{where} .mention", has_text=f"@{name}")
        DRIVE.check(there.evaluate("(one) => getComputedStyle(one).cursor") == "pointer", f"{name} shows no hand in {where}")
        there.click()
        card.locator(".name", has_text=name).wait_for()
        emil.keyboard.press("Escape")
        card.wait_for(state="detached")
    DRIVE.check(emil.locator("#write .mention", has_text="Old Friend").count() == 0, "somebody who left can be pressed")
    DRIVE.reading(emil)
    DRIVE.check(emil.locator("article a.mention").count() == 4, "reading does not show everybody named")
    emil.locator("article a.mention", has_text="@Lucile").click()
    card.locator(".name", has_text="Lucile").wait_for()
AS_IT_WAS_KEPT_BEFORE = """
window.__ordenChatsEverywhere = false
if (window === top) {
  const { who, chats } = JSON.parse(localStorage.getItem('orden:account-known'))
  localStorage.setItem('orden:todos-owner', who)
  localStorage.setItem('orden:chat-spaces', JSON.stringify(chats))
  localStorage.removeItem('orden:account-known')
  for (const key of Object.keys(localStorage)) if (key.startsWith('orden-')) localStorage.removeItem(key)
  indexedDB.deleteDatabase('orden-kept')
}"""
@DRIVE.part(bare=True)
def updated(browser: Any) -> None:
    TEAM.says("Lucile", TEAM.chat("Standing"), "Still here after the update")
    emil = desk(browser, "Emil", "Standing", errors=False)
    row(emil, "Still here").wait_for()
    emil.add_init_script(AS_IT_WAS_KEPT_BEFORE)
    for away in (True, False):
        gone = lose(emil, "**/v1/**", "**/v2/**") if away else None
        ended = "requestfailed" if away else "requestfinished"
        with emil.expect_event(ended, lambda one: one.url.endswith("/v2/chats"), timeout=90_000):
            emil.reload()
            DRIVE.ready(emil)
        emil.locator(".chat-tab .main .composer").wait_for(timeout=60_000)
        if gone:
            DRIVE.check(emil.evaluate("() => window.ordenApp.account.unreached"), "the account was reached")
            gone.found()
            emil.evaluate("() => window.dispatchEvent(new Event('online'))")
        row(emil, "Still here").wait_for(timeout=90_000)
        DRIVE.wait_for(emil, "!!JSON.parse(localStorage.getItem('orden:account-known'))?.chats", "the account to be known again")
raise SystemExit(DRIVE.play("chats between three browsers: live, offline, found again, filed and deleted", TEAM.start, args=AWAKE))
