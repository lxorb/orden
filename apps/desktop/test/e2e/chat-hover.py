import json
import sys
from typing import Any
from playwright.sync_api import Page, Route
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong = DRIVE.say, DRIVE.wrong
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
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
  openChat('/spaces/Team/thesis.chat')
}
"""
BOX = "document.querySelector('.chat-tab .scroller')"
BAR = ".chat-tab .bar[role=toolbar]"
TIP_BESIDE = """
(selector) => {
  const button = document.querySelector(selector)
  const tip = document.querySelector('[role=tooltip]')
  if (!tip || !button) return { tip: null }
  const a = tip.getBoundingClientRect()
  const b = button.getBoundingClientRect()
  return {
    tip: tip.textContent.trim(),
    gap: Math.max(b.top - a.bottom, a.top - b.bottom),
    across: Math.max(0, a.left - b.right, b.left - a.right),
  }
}
"""
ICON_BUTTONS = """
(scope) => [...document.querySelectorAll(`${scope} button[aria-label]`)]
  .filter((one) => !one.textContent.trim() && !one.title && one.querySelector('svg') && one.getClientRects().length && !one.disabled)
  .map((one, at) => { one.dataset.iconAt = String(at); return [String(at), one.getAttribute('aria-label')] })
"""
kept: dict[str, Any] = {}
def reminders_server(route: Route) -> None:
    request = route.request
    tail = request.url.split("/v2/chats/reminders", 1)[1].split("?", 1)[0].strip("/")
    if request.method == "PUT" and tail:
        body = request.post_data_json
        kept[tail] = {"id": tail, **body, "sentAt": None}
        route.fulfill(status=200, content_type="application/json", body=json.dumps(kept[tail]))
    elif request.method == "DELETE" and tail:
        kept.pop(tail, None)
        route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
    else:
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"reminders": list(kept.values())}))
def wait_for(page: Page, expression: str, what: str, patience: float = 30) -> bool:
    return DRIVE.waited(page, expression, what, patience)
def shot(page: Page, name: str) -> None:
    DRIVE.settled(page)
    page.wait_for_timeout(250)
    DRIVE.shot(page, name)
def hovered_row(page: Page) -> bool:
    page.evaluate(f"() => {{ const box = {BOX}; box.scrollTop = box.scrollHeight }}")
    DRIVE.settled(page)
    page.query_selector_all(".chat-tab .message")[-3].hover(position={"x": 200, "y": 12})
    return wait_for(page, f"document.querySelector('{BAR}')", "the hover bar")
def placed(page: Page) -> None:
    where = page.evaluate(
        f"""() => {{
          const bar = document.querySelector('{BAR}').getBoundingClientRect()
          const row = [...document.querySelectorAll('.chat-tab .message')].find((one) => one.matches(':hover'))
          if (!row) return null
          const box = row.getBoundingClientRect()
          return {{ right: box.right - bar.right, top: bar.top - box.top, height: bar.height }}
        }}"""
    )
    say(f"bar against its row: {where}")
    if not where:
        wrong("no row under the pointer while the bar showed")
        return
    if where["right"] < 0 or where["right"] > 32:
        wrong(f"the bar's right edge stands {where['right']:.0f}px in from the row's right edge, not at its top right")
    if where["top"] > 4 or where["top"] < -where["height"]:
        wrong(f"the bar sits {where['top']:.0f}px from the row's top, not on it")
def tipped(page: Page, selector: str, label: str, away: bool = True) -> None:
    if away:
        page.mouse.move(700, 300)
        page.wait_for_timeout(150)
    page.hover(selector)
    page.wait_for_timeout(900)
    seen = page.evaluate(TIP_BESIDE, selector)
    if not seen.get("tip"):
        wrong(f"no tooltip over {label!r}")
    elif seen["gap"] > 12 or seen["across"] > 0:
        wrong(f"the tooltip of {label!r} is not beside it: {seen}")
    else:
        say(f"{label}: {seen['tip']!r}")
def bar_tips(page: Page) -> None:
    labels = page.evaluate(f"() => [...document.querySelectorAll('{BAR} button')].map((one) => one.getAttribute('aria-label'))")
    say(f"bar buttons: {labels}")
    if labels[-3:] != ["Reply", "Forward", "More"] or labels[3] != "Add reaction" or len(labels) != 7:
        wrong(f"the bar is not three reactions, add reaction, reply, forward and more: {labels}")
    for label in labels:
        hovered_row(page)
        page.wait_for_timeout(150)
        tipped(page, f"{BAR} [aria-label=\"{label}\"]", label, away=False)
    hovered_row(page)
    page.hover(f"{BAR} [aria-label=\"Reply\"]")
    page.wait_for_timeout(900)
    shot(page, "hover-2-tip")
def every_icon_button(page: Page, scope: str) -> None:
    found = page.evaluate(ICON_BUTTONS, scope)
    say(f"icon buttons in {scope}: {[label for _, label in found]}")
    for at, label in found:
        tipped(page, f"{scope} button[data-icon-at=\"{at}\"]", label)
def menu(page: Page) -> None:
    hovered_row(page)
    page.click(f"{BAR} [aria-label=\"More\"]")
    if not wait_for(page, "document.querySelector('[role=menu]')", "the message menu"):
        return
    rows = page.evaluate(
        """() => [...document.querySelector('[role=menu] .rows[data-level="0"]').children].map((one) =>
          one.tagName === 'HR' ? '-' : [one.textContent.trim(), !!one.querySelector('svg')])"""
    )
    say(f"menu: {rows}")
    labels = [one if one == "-" else one[0] for one in rows]
    for want in ("Mark unread", "Copy text", "Save message", "Copy link", "Add a reminder"):
        if not any(isinstance(one, str) and one.startswith(want) for one in labels):
            wrong(f"the menu has no {want!r}")
    if labels.count("-") < 2:
        wrong("the menu is not in groups")
    bare = [one[0] for one in rows if one != "-" and not one[1]]
    if bare:
        wrong(f"menu rows without an icon: {bare}")
    red = page.evaluate(
        """() => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--danger)'
          document.body.append(probe)
          const danger = getComputedStyle(probe).color
          probe.remove()
          return [...document.querySelectorAll('[role=menu] .rows[data-level="0"] [role=menuitem]')]
            .filter((one) => /^(Report|Block )/.test(one.textContent.trim()))
            .map((one) => [one.textContent.trim(), getComputedStyle(one).color === danger,
              getComputedStyle(one.querySelector('svg')).color === danger])
        }"""
    )
    say(f"report and block: {red}")
    if len(red) != 2 or not all(one[1] and one[2] for one in red):
        wrong(f"Report and Block are not red, label and icon: {red}")
    shot(page, "hover-3-menu")
    page.hover("[role=menu] .rows[data-level='0'] [role=menuitem]:has-text('Add a reminder')")
    if wait_for(page, "document.querySelectorAll('[role=menu]').length > 1", "the reminder times"):
        times = page.evaluate("() => document.querySelector('[role=menu] .side').textContent")
        say(f"reminder times: {times}")
        for want in ("In 30 min", "In 1 hour", "In 3 hours", "Tomorrow at 9:00", "Monday at 9:00", "Custom"):
            if want not in times:
                wrong(f"the reminder times have no {want!r}")
        shot(page, "hover-4-remind")
        page.click("[role=menu] .side [role=menuitem]:has-text('In 1 hour')")
        if not wait_for(page, "!document.querySelector('[role=menu]')", "the menu to close"):
            return
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
        if wait_for(page, "document.querySelector('.chats .entry')", "the Chats panel"):
            page.click(".chats button.orden-row:has-text('Saved')")
            if wait_for(page, "document.querySelector('.chats .reminder')", "the reminder under Saved"):
                shot(page, "hover-5-saved")
                tipped(page, ".chats .reminder .cancel", "Cancel reminder")
                page.click(".chats .reminder .cancel")
                wait_for(page, "!document.querySelector('.chats .reminder')", "the reminder to be cancelled")
def own_menu(page: Page) -> None:
    page.click(".chat-tab .composer .cm-content")
    page.keyboard.type("Draft is up", delay=10)
    page.keyboard.press("Enter")
    if not wait_for(page, "[...document.querySelectorAll('.chat-tab .message:not(.pending)')].at(-1)?.textContent.includes('Draft is up')", "the post to land"):
        return
    page.locator(".chat-tab .message").last.click(button="right")
    if not wait_for(page, "document.querySelector('[role=menu]')", "the menu of one's own message"):
        return
    rows = page.evaluate(
        """() => [...document.querySelector('[role=menu] .rows[data-level="0"]').children].map((one) => one.tagName === 'HR' ? '-' : one.textContent.trim())"""
    )
    say(f"own menu: {rows}")
    if rows[-1] != "Delete message":
        wrong(f"one's own message does not end its menu with Delete message: {rows}")
    if "Edit message" not in rows:
        wrong("one's own message has no Edit message")
    shot(page, "hover-6-own-menu")
    page.keyboard.press("Escape")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme, device_scale_factor=2)
            kept.clear()
            page.route("**/v2/chats/reminders**", reminders_server)
            DRIVE.open(page)
            page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
            DRIVE.sign_in(page)
            page.evaluate(START)
            if wait_for(page, "document.querySelectorAll('.chat-tab .message').length > 4", "the chat's rows") and hovered_row(page):
                shot(page, f"hover-{scheme}-1-bar")
                placed(page)
                if scheme == "light":
                    bar_tips(page)
                    every_icon_button(page, ".chat-tab header.head")
                    every_icon_button(page, ".chat-tab .composer")
                    menu(page)
                    own_menu(page)
                else:
                    page.click(f"{BAR} [aria-label=\"More\"]")
                    if wait_for(page, "document.querySelector('[role=menu]')", "the message menu"):
                        shot(page, "hover-dark-3-menu")
            page.context.close()
    return DRIVE.verdict("the hover bar sits at its row's top right, every icon button says what it does, and the menu sets a reminder")
raise SystemExit(main())
