import sys
from playwright.sync_api import Page
import harness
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
  made.store.delay = 50
  useStore(made.store)
  window.__chats = made
  const { openChat } = await import('/src/lib/chats-client/src/view/open.ts')
  openChat(arguments[0])
}
"""
HELD = "() => window.__chats.store.must(window.__chats.thesis).scheduled.map((one) => ({ message: one.post.message, body: one.post.body, at: one.sendAt }))"
ROWS = """(label) => {
  const named = [...document.querySelectorAll('.menu .orden-row')].filter((one) => one.querySelector('.orden-row-label')?.textContent.trim().startsWith(label))
  const rows = named.at(-1)?.closest('.rows')
  return rows ? [...rows.querySelectorAll('.orden-row')].map((one) => ({
    label: one.querySelector('.orden-row-label')?.textContent.trim(),
    icon: !!one.querySelector('svg.mark *'),
    disabled: one.disabled,
  })) : []
}"""
ADD = ".chat-tab .composer .tool[aria-label='Add']"
def wait_for(page: Page, expression: str, what: str, patience: float = 30) -> bool:
    return DRIVE.waited(page, expression, what, patience)
def shot(page: Page, name: str) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(250)
    DRIVE.shot(page, name)
def begin(page: Page, scheme: str) -> bool:
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    DRIVE.sign_in(page)
    page.evaluate(START.replace("arguments[0]", repr(THESIS)))
    return wait_for(page, "document.querySelectorAll('.chat-tab .message').length > 4", "the chat's rows")
def row(page: Page, starts: str) -> None:
    page.locator(".menu .orden-row", has_text=starts).last.click()
def opened(page: Page, label: str) -> list[dict[str, object]]:
    seen = f"[...document.querySelectorAll('.menu .orden-row-label')].some((one) => one.textContent.trim().startsWith({label!r}))"
    wait_for(page, seen, f"a menu with {label!r}")
    page.wait_for_timeout(200)
    return page.evaluate(ROWS, label)  # type: ignore[no-any-return]
def held_menu(page: Page) -> list[dict[str, object]]:
    page.click(".chat-tab .composer .waiting")
    opened(page, "")
    page.locator(".menu .orden-row").first.click()
    return opened(page, "Send now")
def typed(page: Page, words: str) -> None:
    page.click(".chat-tab .composer .cm-content")
    page.keyboard.press("Control+A")
    page.keyboard.type(words, delay=5)
def plus_menu(page: Page, prefix: str) -> None:
    page.click(ADD)
    rows = opened(page, "Upload a file")
    labels = [one["label"] for one in rows]
    say(f"{prefix}: the + menu reads {labels}")
    if labels != ["Upload a file", "Create poll", "Schedule message"]:
        wrong(f"{prefix}: the + menu offers {labels}")
    if not all(one["icon"] for one in rows):
        wrong(f"{prefix}: an entry of the + menu has no icon: {rows}")
    if not rows[-1]["disabled"]:
        wrong(f"{prefix}: Schedule message is open with nothing written")
    shot(page, f"{prefix}-1-plus")
    page.keyboard.press("Escape")
def schedule(page: Page, prefix: str) -> None:
    typed(page, "Standup notes at ten")
    page.click(ADD)
    opened(page, "Schedule message")
    row(page, "Schedule message")
    times = [one["label"] for one in opened(page, "Tomorrow at")]
    say(f"{prefix}: the times are {times}")
    if not any(str(one).startswith("Tomorrow at") for one in times) or "Custom…" not in times:
        wrong(f"{prefix}: the schedule submenu offers {times}")
    shot(page, f"{prefix}-2-times")
    row(page, "Tomorrow at")
    if not wait_for(page, "document.querySelector('.chat-tab .composer .waiting')?.textContent.trim() === '1'", "one scheduled message in the foot"):
        return
    held = page.evaluate(HELD)
    composer = page.evaluate("() => document.querySelector('.chat-tab .composer .cm-content').textContent")
    if len(held) != 1 or held[0]["body"] != "Standup notes at ten" or composer.strip():
        wrong(f"{prefix}: after scheduling held {held}, composer {composer!r}")
def edit_held(page: Page, prefix: str) -> None:
    before = page.evaluate(HELD)
    if not before:
        return
    typed(page, "half a thought")
    actions = [one["label"] for one in held_menu(page)]
    if actions != ["Edit", "Change time", "Send now", "Delete"]:
        wrong(f"{prefix}: a held message offers {actions}")
    shot(page, f"{prefix}-3-held")
    row(page, "Edit")
    if not wait_for(page, "document.querySelector('.chat-tab .composer .aside')?.textContent.includes('Editing scheduled message')", "the composer editing the held message"):
        return
    words = page.evaluate("() => document.querySelector('.chat-tab .composer .cm-content').textContent")
    if words != "Standup notes at ten":
        wrong(f"{prefix}: editing loaded {words!r}")
    shot(page, f"{prefix}-4-editing")
    typed(page, "Standup at eleven")
    page.keyboard.press("Enter")
    if wait_for(page, f"(({HELD})())[0]?.body === 'Standup at eleven'", "the held message changed"):
        after = page.evaluate(HELD)
        if len(after) != 1 or after[0]["message"] != before[0]["message"] or after[0]["at"] != before[0]["at"]:
            wrong(f"{prefix}: editing made {after} of {before}")
    back = page.evaluate("() => document.querySelector('.chat-tab .composer .cm-content').textContent")
    if back != "half a thought":
        wrong(f"{prefix}: the draft written before editing came back as {back!r}")
def change_time(page: Page, prefix: str) -> None:
    if not page.evaluate(HELD):
        return
    held_menu(page)
    row(page, "Change time")
    opened(page, "Custom…")
    row(page, "Custom…")
    if wait_for(page, "[...document.querySelectorAll('[role=dialog]')].some((one) => one.textContent.includes('Schedule message'))", "the custom time sheet"):
        shot(page, f"{prefix}-5-custom")
        for one in harness.dates_fit(page, "[role=dialog]:has(.date)"):
            wrong(f"{prefix}: the custom time: {one}")
        page.keyboard.press("Escape")
        wait_for(page, "![...document.querySelectorAll('[role=dialog]')].some((one) => one.textContent.includes('Schedule message'))", "the sheet to close")
def send_now(page: Page, prefix: str) -> None:
    if not page.evaluate(HELD):
        return
    held_menu(page)
    row(page, "Send now")
    if wait_for(page, f"(({HELD})()).length === 0 && [...document.querySelectorAll('.chat-tab .message .body')].some((one) => one.textContent.includes('Standup at eleven'))", "the held message sent now"):
        say(f"{prefix}: Send now posted the held message and left nothing held")
    wait_for(page, "!document.querySelector('.chat-tab .composer .waiting')", "the scheduled count to go")
def poll(page: Page, prefix: str) -> None:
    page.click(ADD)
    opened(page, "Create poll")
    row(page, "Create poll")
    if not wait_for(page, "document.querySelector('input[aria-label=Question]')", "the poll sheet"):
        return
    page.fill("input[aria-label=Question]", "Where do we meet?")
    answers = page.locator("input[aria-label=Answer]")
    answers.nth(0).fill("Library")
    answers.nth(1).fill("Mensa")
    page.locator("input[aria-label=Answer]").nth(2).fill("Online")
    page.click("button[role=switch]:has-text('Several answers')")
    shot(page, f"{prefix}-6-poll-sheet")
    page.click("button.send:has-text('Send')")
    card = ".chat-tab .message .poll"
    if not wait_for(page, f"[...document.querySelectorAll('{card}')].some((one) => one.textContent.includes('Where do we meet?'))", "the poll card"):
        return
    target = f"{card}:has-text('Where do we meet?')"
    page.locator(f"{target} .answer").nth(0).click()
    page.locator(f"{target} .answer").nth(2).click()
    chosen = f"[...document.querySelectorAll('{card}')].some((one) => one.textContent.includes('Where do we meet?') && one.querySelectorAll('.answer.is-on').length === 2)"
    if not wait_for(page, chosen, "two answers chosen"):
        return
    shot(page, f"{prefix}-7-poll-voted")
    page.locator(f"{target} .end").click()
    if wait_for(page, f"[...document.querySelectorAll('{card}')].some((one) => one.textContent.includes('Where do we meet?') && one.textContent.includes('Ended') && !one.querySelector('.end') && [...one.querySelectorAll('.answer')].every((answer) => answer.disabled))", "the poll to end"):
        say(f"{prefix}: the poll ended, its two votes kept")
    shot(page, f"{prefix}-8-poll-ended")
def desktop(page: Page, scheme: str) -> None:
    if not begin(page, scheme):
        return
    prefix = f"desk-{scheme}"
    plus_menu(page, prefix)
    schedule(page, prefix)
    edit_held(page, prefix)
    change_time(page, prefix)
    send_now(page, prefix)
    poll(page, prefix)
def phone(page: Page, scheme: str) -> None:
    if not begin(page, scheme):
        return
    prefix = f"phone-{scheme}"
    plus_menu(page, prefix)
    schedule(page, prefix)
    edit_held(page, prefix)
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
    return DRIVE.verdict("the + menu has icons, schedules, edits and sends held messages, and makes and ends polls")
raise SystemExit(main())
