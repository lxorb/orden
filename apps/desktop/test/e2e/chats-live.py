import json
import sys
import time
from typing import Any
from playwright.sync_api import Browser, BrowserContext, Page
import harness
from harness import CHATS_ON, Drive

DRIVE = Drive(__file__, served=False)
say, wrong = DRIVE.say, DRIVE.wrong
ORIGIN = harness.worker_origin()
sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
OWNER, MEMBER, READER = "emil@example.com", "lucile@example.com", "mia@example.com"
NAMES = {OWNER: "Emil", MEMBER: "Lucile", READER: "Mia"}
SPACE = "Team"
LIVE = 15
SYNCED = 60
OFFLINE: set[str] = set()
UNLOADED = ("Failed to fetch dynamically imported module", "Unable to preload CSS")
class Worker(harness.Worker):
    def __init__(self) -> None:
        super().__init__(DRIVE)
def wait(page: Page, script: str, what: str, arg: object = None, patience: float = LIVE) -> Any:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script, arg)
        if answer:
            return answer
        page.wait_for_timeout(100)
    raise SystemExit(f"gave up waiting for {what}")
def came(page: Page, script: str, what: str, arg: object = None, patience: float = LIVE) -> float | None:
    start = time.monotonic()
    try:
        wait(page, script, what, arg, patience)
    except SystemExit:
        wrong(f"gave up waiting for {what}")
        return None
    return time.monotonic() - start
def heard(label: str, error: str) -> None:
    if label in OFFLINE and error.startswith(UNLOADED):
        say(f"[{label}] offline, a part of the app could not load: {error[:160]}")
    else:
        wrong(f"[{label}] page error: {error}")
def signed_in(browser: Browser, token: str, label: str) -> tuple[BrowserContext, Page]:
    context = browser.new_context(viewport={"width": 1180, "height": 760})
    context.add_init_script(CHATS_ON)
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on(
        "console",
        lambda message: say(f"[{label}] {message.type}: {message.text[:240]}")
        if message.type == "error"
        else None,
    )
    page.on("pageerror", lambda error: heard(label, str(error)))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    wait(page, "() => !!window.ordenApp && window.ordenApp.account.signedIn", f"[{label}] the session", patience=40)
    return context, page
def show_space(page: Page, label: str, space_id: str) -> str:
    root = wait(
        page,
        "(id) => { const space = window.ordenApp.workspace.spaces.find("
        "  (one) => window.ordenApp.sync.remoteIdFor(one.root) === id);"
        " if (!space) return null; window.ordenApp.workspace.showSpace(space.id); return space.root }",
        f"[{label}] the shared space",
        space_id,
        patience=SYNCED,
    )
    page.evaluate(CHATS_HERE, root)
    return str(root)
CHATS_HERE = """
(root) => {
  const key = 'orden:space-chats'
  const kept = JSON.parse(localStorage.getItem(key) || '{}')
  localStorage.setItem(key, JSON.stringify({ ...kept, [root]: true }))
  dispatchEvent(new StorageEvent('storage', { key }))
}
"""
CHAT_PATH = """
async (name) => {
  const { chats } = await window.ordenApp.chats()
  const entry = chats.list.find((one) => one.name === name && one.path)
  return entry ? { id: entry.id, path: entry.path } : null
}
"""
OPEN = "async (path) => { const one = await window.ordenApp.chats(); one.openChat(path) }"
def open_chat(page: Page, label: str, name: str) -> dict[str, str]:
    try:
        found = wait(page, CHAT_PATH, f"[{label}] the chat's pointer", name, patience=SYNCED)
    except SystemExit:
        said = page.evaluate(
            "async () => { const { chats } = await window.ordenApp.chats();"
            " const walk = (e) => e ? [e.path, ...(e.children ?? []).flatMap(walk)] : [];"
            " return { list: chats.list.map((e) => [e.id, e.root, e.path, e.name]), ready: chats.ready,"
            " tree: walk(window.ordenApp.workspace.tree), spaces: window.ordenApp.workspace.spaces.map((s) => s.root) } }"
        )
        say(f"[{label}] holds {json.dumps(said)}")
        again = page.evaluate(
            "async () => { const { chats } = await window.ordenApp.chats(); await chats.lookAgain();"
            " const one = chats.list.map((e) => [e.id, e.path]); await chats.reconnected();"
            " return [one, chats.list.map((e) => [e.id, e.path]), window.ordenApp.account.user?.email] }"
        )
        say(f"[{label}] looked again: {json.dumps(again)}")
        raise
    page.evaluate(OPEN, found["path"])
    wait(
        page,
        "() => !!document.querySelector('.chat-tab .timeline, .chat-tab .waiting, .chat-tab .main')",
        f"[{label}] the chat's tab",
        patience=SYNCED,
    )
    return found  # type: ignore[no-any-return]
def rows_with(page: Page, words: str) -> int:
    return page.evaluate(  # type: ignore[no-any-return]
        "(words) => [...document.querySelectorAll('.chat-tab .main .message .body')]"
        ".filter((one) => one.textContent.includes(words)).length",
        words,
    )
def has_row(words: str) -> str:
    return (
        "() => [...document.querySelectorAll('.chat-tab .main .message .body')]"
        f".some((one) => one.textContent.includes({json.dumps(words)}))"
    )
def type_in(page: Page, words: str, where: str = ".chat-tab .main .composer .cm-content") -> None:
    page.click(where)
    page.keyboard.type(words, delay=8)
    page.keyboard.press("Enter")
def row_of(page: Page, words: str):  # noqa: ANN201 - a locator
    return page.locator(".chat-tab .main .message", has=page.locator(".body", has_text=words)).first
def offered(page: Page, words: str, what: str) -> None:
    wait(
        page,
        "(words) => [...document.querySelectorAll('#orden-palette-list .orden-row')]"
        ".some((one) => one.textContent.includes(words))",
        what,
        words,
    )
IN_CHAT = "in:#Chat "
FOUND = """(words) => [...document.querySelectorAll('.chats .orden-row')]
  .filter((one) => !one.classList.contains('entry') && one.textContent.includes(words))"""
def everywhere(owner: Page, root: str) -> None:
    owner.keyboard.press("Escape")
    owner.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
    owner.locator(".chats .find input").fill("second draft")
    found = came(owner, f"() => ({FOUND})('the second draft').length > 0", "[Emil] the message in the Chats search")
    if found is not None:
        DRIVE.shot(owner, "emil-chats-search")
        say("the Chats search found the message beside the chats")
    owner.locator(".chats .find input").fill("")
    owner.click(".chat-tab .main .composer .cm-content")
    owner.keyboard.press("Control+f")
    came(
        owner,
        "() => document.querySelector('.chats .find input')?.value === 'in:#Chat '",
        "[Emil] Ctrl+F in the chat, the Chats search on it",
    )
    owner.locator(".chats .find input").fill(IN_CHAT + "figures")
    came(owner, f"() => ({FOUND})('figures').length > 0", "[Emil] the chat's own search, its messages")
    DRIVE.shot(owner, "emil-chat-search")
    owner.locator(".chats .orden-row:not(.entry)", has_text="figures").first.click()
    came(owner, "() => !!document.querySelector('.chat-tab .message.flash')", "[Emil] the hit flashed")
    row_of(owner, "could you look at the figures").click(button="right")
    owner.get_by_role("menuitem", name="Add as task").click()
    came(
        owner,
        "() => [...document.querySelectorAll('[role=dialog] input')].some((one) => one.value.includes('could you look'))",
        "[Emil] quick add, filled with the message",
    )
    DRIVE.shot(owner, "emil-quick-add")
    owner.keyboard.press("Enter")
    task = wait(
        owner,
        "async () => { const { todos } = await window.ordenApp.tasks();"
        " const one = todos.todos.find((todo) => todo.description.includes('orden://chat/'));"
        " return one ? `${one.title}\\n${one.description}` : null }",
        "[Emil] the task in the todos, with its link",
    )
    link = next((word for word in task.replace("(", " ").replace(")", " ").split() if word.startswith("orden://chat/")), "")
    say(f"the task landed in the todos: {task.strip().splitlines()[-2:]}")
    owner.keyboard.press("Escape")
    came(owner, "() => !document.querySelector('.orden-scrim')", "[Emil] quick add put away")
    owner.evaluate("() => window.ordenApp.workspace.closeActive()")
    owner.evaluate("async (link) => (await window.ordenApp.chats()).openChatLink(link)", link)
    came(owner, "() => !!document.querySelector('.chat-tab .message.flash')", "[Emil] the task's link, opening the message")
    owner.evaluate(
        "async (path) => { const { writeFile } = await window.ordenApp.tasks();"
        " await writeFile(path, '# Plan\\n\\nThe figures go in on Friday.\\n');"
        " await window.ordenApp.workspace.fileCame(path, 'file');"
        " await window.ordenApp.workspace.loadTree() }",
        f"{root}/Plan.md",
    )
    tree = "() => { const walk = (e) => e ? [e.path, ...(e.children ?? []).flatMap(walk)] : []; return walk(window.ordenApp.workspace.tree) }"
    try:
        wait(owner, f"() => ({tree})().some((one) => one.endsWith('/Plan.md'))", "[Emil] the note Plan")
    except SystemExit:
        say(f"[Emil] the tree: {owner.evaluate(tree)}")
        raise
    owner.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    plan = owner.locator(".row[data-path$='Plan.md']").first
    plan.wait_for(timeout=10_000)
    plan.click()
    owner.keyboard.press("Control+Shift+P")
    owner.keyboard.type("Send to chat", delay=10)
    offered(owner, "Send to chat", "[Emil] Send to chat in the palette")
    owner.keyboard.press("Enter")
    wait(
        owner,
        "() => document.activeElement?.matches(\"[role=dialog] input[placeholder='Chat']\")",
        "[Emil] the chats to send to",
        patience=SYNCED,
    )
    owner.keyboard.type("Chat", delay=10)
    wait(
        owner,
        "() => [...document.querySelectorAll('[role=dialog] .found-row')].some((one) => one.textContent.includes('Chat'))",
        "[Emil] the chat to send to",
    )
    owner.keyboard.press("Enter")
    came(
        owner,
        "() => document.querySelector('.chat-tab .main .composer .cm-content')?.textContent.includes('Plan')",
        "[Emil] the composer, holding the note's link",
    )
    owner.click(".chat-tab .main .composer .cm-content")
    owner.keyboard.press("End")
    owner.keyboard.type("for tomorrow", delay=10)
    owner.keyboard.press("Enter")
    came(
        owner,
        "() => [...document.querySelectorAll('.chat-tab .main .message .card strong')].some((one) => one.textContent === 'Plan')",
        "[Emil] the note as a live card",
    )
    DRIVE.shot(owner, "emil-note-card")
LISTED = """
async (id) => {
  const { chats } = await window.ordenApp.chats()
  return { has: chats.list.some((one) => one.id === id), nameless: chats.list.filter((one) => !one.name).length }
}
"""
BLANK_ROWS = """
() => [...document.querySelectorAll('.orden-row.entry .orden-row-label')]
  .filter((one) => !one.textContent.trim()).length
"""
def deleted(worker: Any, tokens: dict[str, str], owner: Page, member: Page) -> None:
    owner.evaluate("async () => (await window.ordenApp.chats()).makeChat()")
    field = owner.locator(".chats input[aria-label='New chat']")
    field.fill("Doomed")
    field.press("Enter")
    doomed = wait(owner, CHAT_PATH, "[Emil] the second chat's pointer", "Doomed", patience=SYNCED)
    wait(member, CHAT_PATH, "[Lucile] the second chat's pointer", "Doomed", patience=SYNCED)
    owner.evaluate("(path) => window.ordenApp.workspace.remove(path, false)", doomed["path"])
    took = came(owner, f"async () => !(await ({LISTED})({json.dumps(doomed['id'])})).has", "[Emil] the deleted chat gone")
    if took is not None:
        say(f"Emil's list let the deleted chat go after {took:.2f}s")
    took = came(
        member,
        f"async () => !(await ({LISTED})({json.dumps(doomed['id'])})).has",
        "[Lucile] the deleted chat gone",
        patience=SYNCED,
    )
    if took is not None:
        say(f"Lucile's list let it go after {took:.2f}s")
    listed = [one["id"] for one in worker.request("/v2/chats", tokens[MEMBER])["chats"]]
    if doomed["id"] in listed:
        wrong("the account still lists the deleted chat to Lucile")
    member.reload(wait_until="domcontentloaded")
    wait(member, "() => !!window.ordenApp && window.ordenApp.account.signedIn", "[Lucile] the session again", patience=40)
    wait(member, "async () => (await window.ordenApp.chats()).chats.ready", "[Lucile] the chats' store again", patience=40)
    member.wait_for_timeout(2000)
    for page, label in ((owner, "Emil"), (member, "Lucile")):
        said = page.evaluate(LISTED, doomed["id"])
        if said["has"]:
            wrong(f"[{label}] still lists the deleted chat")
        if said["nameless"]:
            wrong(f"[{label}] lists {said['nameless']} chats with no name")
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
        page.wait_for_timeout(300)
        blank = page.evaluate(BLANK_ROWS)
        if blank:
            wrong(f"[{label}] draws {blank} rows with no name in the Chats panel")
    DRIVE.shot(member, "deleted-chat-gone")
    say("the deleted chat is listed nowhere, after a reload too")
def main() -> int:
    worker = Worker()
    with DRIVE.session(
        args=[
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
        ],
    ) as browser:
        worker.start()
        tokens = {email: worker.account(email) for email in NAMES}
        for email, name in NAMES.items():
            worker.request("/v1/me", tokens[email], {"name": name}, method="PATCH")
        space = worker.request("/v1/spaces", tokens[OWNER], {"name": SPACE})["space"]
        for email, role in ((MEMBER, "write"), (READER, "read")):
            worker.request(
                f"/v1/spaces/{space['id']}/share/invite", tokens[OWNER], {"email": email, "role": role}
            )
            link = worker.waits_for_mail(email, r"/join/([a-f0-9]+)", f"{email}'s invitation").group(1)
            worker.request(f"/v1/join/{link}", tokens[email], {})
        say(f"{SPACE} is shared with Lucile to write and Mia to read")
        _, owner = signed_in(browser, tokens[OWNER], "Emil")
        member_context, member = signed_in(browser, tokens[MEMBER], "Lucile")
        _, reader = signed_in(browser, tokens[READER], "Mia")
        root = show_space(owner, "Emil", space["id"])
        if root != f"/{SPACE}":
            roots = owner.evaluate("() => window.ordenApp.workspace.spaces.map((one) => one.root)")
            say(f"[Emil] the shared space came in at {root}, among {roots}")
        wait(owner, "async () => (await window.ordenApp.chats()).chats.ready", "[Emil] the chats' store", patience=40)
        owner.evaluate("async () => (await window.ordenApp.chats()).makeChat()")
        field = owner.locator(".chats input[aria-label='New chat']")
        field.fill("Chat")
        field.press("Enter")
        chat = open_chat(owner, "Emil", "Chat")
        say(f"Emil made {chat['id']} at {chat['path']}")
        made = worker.query(f"select space_id, file_id from chats where id = '{chat['id']}'")
        if not made or made[0]["space_id"] != space["id"]:
            wrong(f"the account holds the chat as {made}")
        show_space(member, "Lucile", space["id"])
        open_chat(member, "Lucile", "Chat")
        show_space(reader, "Mia", space["id"])
        open_chat(reader, "Mia", "Chat")
        say("the chat is on all three devices")
        type_in(owner, "Hello **team**, the draft is up")
        took = came(member, has_row("Hello team, the draft is up"), "[Lucile] Emil's message")
        if took is not None:
            say(f"Lucile saw Emil's message after {took:.2f}s")
        came(reader, has_row("Hello team, the draft is up"), "[Mia] Emil's message")
        row_of(member, "Hello team").hover()
        member.locator(".chat-tab [role=toolbar] button[aria-label='Reply']").click()
        wait(member, "() => !!document.querySelector('.chat-tab .replies .composer .cm-content')", "[Lucile] the replies pane")
        type_in(member, "Reading it tonight", ".chat-tab .replies .composer .cm-content")
        took = came(
            owner,
            "() => [...document.querySelectorAll('.chat-tab .main .message .replies .count')]"
            ".some((one) => one.textContent.trim() === '1 reply')",
            "[Emil] the reply's count",
        )
        if took is not None:
            say(f"Emil saw the reply after {took:.2f}s")
        DRIVE.shot(member, "lucile-replies")
        row_of(member, "Hello team").hover()
        emoji = member.locator(".chat-tab [role=toolbar] button.emoji").first
        picked = emoji.get_attribute("aria-label") or ""
        emoji.click()
        took = came(
            owner,
            "(emoji) => [...document.querySelectorAll('.chat-tab .main .reactions button')]"
            ".some((one) => one.textContent.includes(emoji))",
            "[Emil] Lucile's reaction",
            picked,
        )
        if took is not None:
            say(f"Emil saw {picked} after {took:.2f}s")
        owner.click(".chat-tab .main .composer .cm-content")
        owner.keyboard.press("ArrowUp")
        wait(owner, "() => !!document.querySelector('.chat-tab .main .message.editing')", "[Emil] the edit")
        owner.keyboard.press("Control+a")
        owner.keyboard.type("Hello team, the second draft is up", delay=8)
        owner.keyboard.press("Enter")
        took = came(
            member,
            "() => [...document.querySelectorAll('.chat-tab .main .message .body')]"
            ".some((one) => one.textContent.includes('the second draft') && one.querySelector('.edited'))",
            "[Lucile] the edit, marked edited",
        )
        if took is not None:
            say(f"Lucile saw the edit after {took:.2f}s")
        type_in(owner, "this one was a mistake")
        came(member, has_row("this one was a mistake"), "[Lucile] the mistake")
        row_of(owner, "this one was a mistake").click(button="right")
        owner.get_by_role("menuitem", name="Delete").click()
        took = came(
            member,
            "() => ![...document.querySelectorAll('.chat-tab .main .message .body')]"
            ".some((one) => one.textContent.includes('this one was a mistake'))",
            "[Lucile] the mistake gone",
        )
        if took is not None:
            say(f"Lucile saw it deleted after {took:.2f}s")
        DRIVE.shot(owner, "emil-chat")
        DRIVE.shot(member, "lucile-chat")
        member.evaluate("() => window.ordenApp.workspace.closeActive()")
        member.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
        wait(member, "() => !!document.querySelector('.chats .entry')", "[Lucile] the Chats panel")
        type_in(owner, "@Lucile could you look at the figures")
        took = came(
            member,
            "() => [...document.querySelectorAll('.chats .entry')].some((one) =>"
            " one.classList.contains('unread') && one.querySelector('.count:not(.orden-row-meta)')?.textContent.trim() === '1')",
            "[Lucile] the chat unread, with a mention badge",
        )
        if took is not None:
            say(f"Lucile's panel showed the mention after {took:.2f}s")
        DRIVE.shot(member, "lucile-panel-mention")
        open_chat(member, "Lucile", "Chat")
        came(member, has_row("could you look at the figures"), "[Lucile] the mention, in the chat")
        member.bring_to_front()
        took = came(
            member,
            "() => [...document.querySelectorAll('.chats .entry')].every((one) =>"
            " !one.classList.contains('unread') && !one.querySelector('.count:not(.orden-row-meta)'))",
            "[Lucile] the chat read, once it is open in front",
        )
        if took is not None:
            say(f"Lucile's panel showed the chat read after {took:.2f}s")
        OFFLINE.add("Lucile")
        member_context.set_offline(True)
        member.evaluate("() => window.dispatchEvent(new Event('offline'))")
        type_in(member, "Sent while offline")
        came(
            member,
            "() => [...document.querySelectorAll('.chat-tab .main .message.pending')]"
            ".some((one) => one.textContent.includes('Sent while offline'))",
            "[Lucile] the message waiting, with its clock",
        )
        DRIVE.shot(member, "lucile-offline")
        member.wait_for_timeout(3000)
        member_context.set_offline(False)
        OFFLINE.discard("Lucile")
        member.evaluate("() => window.dispatchEvent(new Event('online'))")
        took = came(owner, has_row("Sent while offline"), "[Emil] the message sent offline", patience=40)
        if took is not None:
            say(f"Emil saw the offline message {took:.2f}s after Lucile came back")
        came(
            member,
            "() => !document.querySelector('.chat-tab .main .message.pending')",
            "[Lucile] the clock gone",
            patience=40,
        )
        owner.wait_for_timeout(2000)
        state = worker.request(f"/v2/chats/{chat['id']}/state", tokens[OWNER])
        placed = [one for one in state["messages"] if one["body"] == "Sent while offline"]
        if len(placed) != 1:
            wrong(f"the account placed the offline message {len(placed)} times")
        else:
            say("the account placed it exactly once")
        for page, label in ((owner, "Emil"), (member, "Lucile")):
            if rows_with(page, "Sent while offline") != 1:
                wrong(f"[{label}] draws the offline message {rows_with(page, 'Sent while offline')} times")
        came(reader, has_row("Sent while offline"), "[Mia] the conversation")
        if reader.locator(".chat-tab .main .composer").count():
            wrong("[Mia] has a composer in a chat she may only read")
        row_of(reader, "Hello team").hover()
        if reader.locator(".chat-tab [role=toolbar] button[aria-label='Reply']").count():
            wrong("[Mia] is offered Reply")
        refused = worker.request(
            f"/v2/chats/{chat['id']}/events",
            tokens[READER],
            {"events": [{"kind": "post", "id": "01MIA000000000000000000001", "message": "01MIA000000000000000000002", "body": "let me in"}]},
        )
        result = (refused.get("results") or [{}])[0]
        if "refused" not in result:
            wrong(f"the account placed Mia's post: {result}")
        else:
            say(f"the account refused Mia's post: {result['refused']}")
        DRIVE.shot(reader, "mia-reads")
        everywhere(owner, root)
        deleted(worker, tokens, owner, member)
    return DRIVE.verdict("a chat made, written in, reacted to, edited and deleted live between three browsers")
sys.exit(main())
