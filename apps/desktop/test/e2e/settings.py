import json
import re
from typing import Any
import kit
from harness import MOD, Drive
from look_kit import OVER, PALETTE, PANES, SETTINGS, command, sides

DRIVE = Drive(__file__)
TABS = "() => window.ordenApp.workspace.tabs.filter((one) => one.kind === 'settings').length"
SEARCH = f"{SETTINGS} .search input"
def show(page: Any, pane: str) -> None:
    page.evaluate("(pane) => window.ordenApp.settings.show(pane)", pane)
    page.wait_for_selector(f"{SETTINGS} .body")
def row(page: Any, name: str) -> Any:
    return page.locator(f"{SETTINGS} .orden-setting", has_text=name).first
def turned(page: Any, name: str, on: bool) -> None:
    page.wait_for_selector(f"[role=switch][aria-label='{name}'][aria-checked={str(on).lower()}]")
@DRIVE.part(**kit.DESK)
def every_way_in(page: Any) -> None:
    DRIVE.seed(page, "# Plan\n\nwords")
    sides(page, "tree")
    ways = {
        "the foot of the sidebar": lambda: page.locator("[data-region=foot] [aria-label=Settings]").click(),
        "the key": lambda: page.keyboard.press(f"{MOD}+,"),
        "the palette": lambda: command(page, "Settings"),
    }
    for name, way in ways.items():
        DRIVE.open_note(page, "Plan")
        way()
        page.wait_for_selector(f"{SETTINGS}:visible")
        DRIVE.check(page.evaluate(TABS) == 1, f"{name} opened {page.evaluate(TABS)} tabs of Settings")
    page.locator(SEARCH).first.fill("brackets")
    row(page, "Close brackets and quotes").wait_for()
    page.locator(SEARCH).first.fill("")
    page.locator(f"{SETTINGS} nav .item", has_text="Shortcuts").click()
    page.wait_for_selector(f"{SETTINGS} .shortcut-list")
    page.set_viewport_size({"width": 520, "height": 700})
    page.locator(f"{SETTINGS} header [aria-label=Back]").click()
    page.locator(f"{SETTINGS} nav .item", has_text="Editor").click()
    row(page, "Smart punctuation").wait_for()
@DRIVE.part(**kit.PHONE)
def pages_on_a_phone(page: Any) -> None:
    you, pushed = "[data-pushed=you]", "[data-pushed=settings]"
    sides(page, "tree")
    page.locator("button[data-phone-you]").tap()
    for back in (lambda: page.locator(f"{pushed} [data-phone-back]").tap(), page.go_back):
        page.locator(f"{you} .orden-row", has_text="Editor").first.tap()
        page.wait_for_selector(f"{pushed} {SETTINGS} .body")
        back()
        page.wait_for_selector(pushed, state="detached")
        DRIVE.check(page.locator(you).count(), "one Back left more than one page")
    page.locator(f"{you} .orden-row", has_text="Search settings").first.tap()
    page.locator(f"[data-pushed=settings-search] {SEARCH}").fill("spell")
    page.wait_for_selector(f"[data-pushed=settings-search] {SETTINGS} .orden-box")
    DRIVE.check(page.evaluate(TABS) == 0, "Settings is a tab on a phone")
def rows_fit(page: Any) -> None:
    for pane in PANES:
        show(page, pane)
        over = page.evaluate(OVER)
        DRIVE.check(not over, f"a control leaves its row in {pane}: {over}")
@DRIVE.part(**kit.DESK)
def rows_on_a_desktop(page: Any) -> None:
    rows_fit(page)
@DRIVE.part(**kit.PHONE)
def rows_on_a_phone(page: Any) -> None:
    rows_fit(page)
@DRIVE.part(**kit.DESK)
def ask_ai(page: Any) -> None:
    def answer(route: Any) -> None:
        if route.request.method != "POST":
            route.fulfill(json={"data": [{"id": "fake-small"}]})
            return
        asked = route.request.post_data_json
        told = next((one["content"] for one in asked["messages"] if one["role"] == "system"), "")
        ids = [
            found.group(1) if found else "missing"
            for found in (re.search(rf"^(s\d+) \| [^\n]*{name} \|", told, re.M) for name in ("Close brackets and quotes", "New pages"))
        ]
        changes = [{"id": ids[0], "to": False}, {"id": ids[1], "to": "letter"}]
        words = json.dumps({"say": "It is under Editor.", "show": ids[:1], "change": changes})
        event = {"choices": [{"delta": {"content": words}, "finish_reason": "stop"}]}
        route.fulfill(content_type="text/event-stream", body=f"data: {json.dumps(event)}\n\ndata: [DONE]\n\n")
    page.route(f"{DRIVE.origin}/model/**", answer)
    page.wait_for_function("() => !!window.ordenApp?.ai")
    page.evaluate(kit.PROVIDER, f"{DRIVE.origin}/model")
    held = "() => [window.ordenApp.modes.closeBrackets, window.ordenApp.modes.pagesPaper]"
    before = page.evaluate(held)
    show(page, "general")
    page.locator(SEARCH).first.fill("turn off closing brackets, make new pages Letter")
    page.locator(".orden-setting.ask").click()
    page.locator(".orden-part .said", has_text="It is under Editor.").wait_for()
    DRIVE.check(page.evaluate(held) == before, "a setting changed before it was confirmed")
    page.locator(".orden-part .orden-part .orden-setting", has_text="New pages").get_by_role("button", name="Skip").click()
    page.locator(".orden-part .orden-part .orden-setting", has_text="Close brackets").get_by_role("button", name="Change").click()
    page.locator(".orden-part .orden-part .orden-setting", has_text="Changed").wait_for()
    DRIVE.check(page.evaluate(held) == [not before[0], before[1]], f"the settings went from {before} to {page.evaluate(held)}")
    page.locator(".orden-part .orden-part button.orden-setting").click()
    turned(page, "Close brackets and quotes", not before[0])
@DRIVE.part(**kit.DESK)
def a_key_is_recorded(page: Any) -> None:
    show(page, "shortcuts")
    page.get_by_placeholder("Search shortcuts").fill("Scratchpad")
    entry = page.locator(".shortcut-list .shortcut", has_text="Scratchpad").first
    key = entry.locator("button.key")
    was = key.inner_text()
    for pressed in ("Enter", "Tab", "ArrowLeft"):
        key.click()
        page.keyboard.press(pressed)
        page.keyboard.press("Escape")
        DRIVE.check(key.inner_text() == was, f"{pressed} was taken as a key of the app")
    key.click()
    page.keyboard.press("Control+F9")
    page.locator(".shortcut-list button.key", has_text="F9").wait_for()
    entry.locator("button[aria-label=Reset]").click()
    page.locator(".shortcut-list button.key", has_text=was).first.wait_for()
@DRIVE.part(**kit.DESK)
def experimental_warns_once(page: Any) -> None:
    sheet = page.get_by_role("dialog", name="Turn on experimental features?")
    show(page, "experimental")
    page.get_by_role("switch", name="Databases").click()
    sheet.wait_for()
    page.keyboard.press("Escape")
    sheet.wait_for(state="detached")
    turned(page, "Databases", False)
    page.get_by_role("switch", name="Databases").click()
    sheet.get_by_role("button", name="Turn on").click()
    turned(page, "Databases", True)
    page.get_by_role("switch", name="Password manager").click()
    turned(page, "Password manager", True)
    page.get_by_role("switch", name="Password manager").click()
    turned(page, "Password manager", False)
    page.keyboard.press("Control+Shift+P")
    page.locator(f"{PALETTE} input").fill("pass")
    page.wait_for_selector(f"{PALETTE} [role=option]")
    rows = page.locator(f"{PALETTE} [role=option]").all_inner_texts()
    DRIVE.check(not {"Pass", "Lock Pass"} & {one.split("\n")[0] for one in rows}, f"the palette offers what is turned off: {rows}")
@DRIVE.part(**kit.DESK, permissions=["clipboard-read", "clipboard-write", "local-fonts"])
def rows_that_do_more(page: Any) -> None:
    show(page, "general")
    dates = row(page, "Smart dates")
    was = dates.get_by_role("switch").get_attribute("aria-checked")
    dates.locator(".explain button").focus()
    page.wait_for_selector(".orden-bubble.sentence")
    page.keyboard.press("Enter")
    page.keyboard.press("Space")
    DRIVE.check(dates.get_by_role("switch").get_attribute("aria-checked") == was, "a key on the hint turned its setting")
    version = page.locator(f"{SETTINGS} .orden-setting[title=Copy]")
    said = version.locator(".said").inner_text()
    version.locator(".name").click()
    version.get_by_role("button", name="Copied").wait_for()
    copied = page.evaluate("() => navigator.clipboard.readText()")
    DRIVE.check(copied and said.startswith(copied), f"Version says {said!r} and copies {copied!r}")
    show(page, "appearance")
    font = row(page, "Note font").locator("input")
    font.click()
    first = page.get_by_role("option").first
    name = first.inner_text()
    first.click()
    worn = "() => getComputedStyle(document.documentElement).getPropertyValue('--font-content')"
    DRIVE.wait_for(page, f"({worn})().includes({json.dumps(name)})", f"notes to wear {name}")
    font.fill("Nonexistent Face Of Nobody")
    page.keyboard.press("Tab")
    page.get_by_text("Not installed on this device").wait_for()
@DRIVE.part(**kit.DESK, locale="en-US")
def the_first_day_of_the_week(page: Any) -> None:
    def starts(day: str) -> None:
        sides(page, "tasks")
        page.locator("[data-todos-panel] [data-todo] .body").first.click()
        dated = page.locator("[data-todo-editor] .date", has=page.locator("[aria-label='Start date']"))
        dated.locator("[aria-label='Choose a date']").click()
        head = page.locator("[role=dialog][aria-label='Start date'] [role=grid] th").first
        head.wait_for()
        DRIVE.check(head.get_attribute("abbr") == day, f"the week starts on {head.get_attribute('abbr')}, not {day}")
        page.keyboard.press("Escape")
        head.wait_for(state="detached")
    sides(page, "tasks")
    page.locator("[data-todos-panel] [data-todos-add]").fill("Water the plants")
    page.keyboard.press("Enter")
    starts("Sunday")
    show(page, "general")
    page.locator("[aria-haspopup=listbox][aria-label^='First day of the week']").click()
    page.get_by_role("option", name="Monday").click()
    page.reload()
    DRIVE.ready(page)
    starts("Monday")
@DRIVE.part(**kit.DESK)
def an_agent_gets_what_is_granted(page: Any) -> None:
    DRIVE.wait_for(page, "window.ordenApp.agents", "the agents")
    page.evaluate("() => (window.agentsFake = window.ordenApp.agents.standIn())")
    name = page.evaluate("() => ['Claude Code', 'Orden Claude'].map((one) => window.agentsFake.connect(one).name)[1]")
    show(page, "agents")
    def scopes() -> set[str]:
        grant = page.evaluate("(name) => window.agentsFake.agents.find((one) => one.name === name)", name)
        return set(grant["scopes"])
    def flip(label: str, on: bool) -> None:
        switch = page.locator(".agents").get_by_role("switch", name=label)
        if (switch.get_attribute("aria-checked") == "true") != on:
            switch.click()
        page.wait_for_selector(f".agents [role=switch][aria-label='{label}'][aria-checked={str(on).lower()}]")
    page.locator(".agents .agent", has_text=name).click()
    flip("Run scripts in pages", True)
    flip("Read your cookies", True)
    DRIVE.check({"browser.script", "browser.storage"} <= scopes(), f"two switches on grant only {sorted(scopes())}")
    flip("Act in your tabs", False)
    DRIVE.check(not {"browser.reader", "browser.storage"} & scopes(), f"no tabs still grants {sorted(scopes())}")
    page.locator(".agents .back").click()
    page.locator(".agents .agent", has_text="Claude Code").click()
    field = page.locator(".agents h3:text-is('Sites') + .orden-box input")
    field.fill("https://login.bank2.example/sign-in?next=/")
    field.press("Enter")
    sites = "window.agentsFake.agents.find((one) => one.id === 'claude-code').sites"
    DRIVE.wait_for(page, f"{sites}['bank2.example']", "the site in the grant")
    DRIVE.check(page.evaluate(f"() => {sites}['bank2.example']") == "deny", "a site typed in is not kept out")
raise SystemExit(DRIVE.play("settings open every way, are found, asked for, changed and kept"))
