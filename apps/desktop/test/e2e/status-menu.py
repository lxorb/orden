import json
import sys
import time
from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say = DRIVE.say
SHOTS = DRIVE.shots
ORIGIN = harness.worker_origin()
PATIENCE = 40
OWNER = "status@example.com"
MEMBER = "member@example.com"
WORDS = {"online": "Online", "away": "Away", "dnd": "Do not disturb", "offline": "Offline"}
DETAILS = {"dnd": "You won’t get notifications", "offline": "You’ll appear offline"}
ROWS = """(level) => [...document.querySelectorAll(`[data-level="${level}"] > .orden-row`)].map((row) => ({
  label: row.querySelector('.orden-row-label')?.firstChild?.textContent ?? '',
  detail: row.querySelector('.detail')?.textContent ?? '',
  paths: row.querySelectorAll('svg.mark path').length,
  fill: row.querySelector('svg.mark path')?.getAttribute('fill') ?? '',
  colour: row.querySelector('svg.mark') ? getComputedStyle(row.querySelector('svg.mark')).color : '',
  dots: row.querySelectorAll('.dot').length,
}))"""
SEPARATED = """() => {
  const rows = document.querySelector('[data-level="1"]')
  return rows ? [...rows.children].map((one) => one.tagName.toLowerCase()) : []
}"""


class Worker(harness.Worker):
    def __init__(self) -> None:
        super().__init__(DRIVE)


def wait_for(page: Page, script: str, what: str, arg: object = None):
    until = time.monotonic() + PATIENCE
    while time.monotonic() < until:
        answer = page.evaluate(script, arg)
        if answer:
            return answer
        page.wait_for_timeout(100)
    raise SystemExit(f"gave up waiting for {what}")


def opened(browser: Browser, token: str, scheme: str) -> Page:
    context = browser.new_context(viewport={"width": 1180, "height": 760}, color_scheme=scheme)
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("pageerror", lambda error: say(f"[{scheme}] page error: {error}"))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    wait_for(page, "() => !!window.ordenApp && window.ordenApp.account.signedIn", "the session")
    page.evaluate("() => window.ordenApp.theme.setScheme('system')")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.locator(".foot .who").wait_for(state="visible", timeout=20_000)
    return page


def closed(page: Page, scheme: str) -> None:
    for _ in range(3):
        if not page.evaluate("() => !!document.querySelector('[role=\"menu\"]')"):
            break
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
    page.mouse.click(5, 5)
    wait_for(page, "() => !document.querySelector('[role=\"menu\"]')", f"[{scheme}] the last menu to close")


def painted(page: Page, scheme: str) -> None:
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    wait_for(page, "(want) => window.ordenApp.theme.current === want", f"the {scheme} theme", scheme)
    page.wait_for_timeout(200)


def foot(page: Page, name: str) -> None:
    painted(page, "dark" if name.endswith("dark") else "light")
    box = page.locator(".foot").bounding_box()
    if box:
        page.screenshot(
            path=str(SHOTS / f"{name}.png"),
            clip={"x": box["x"], "y": box["y"] - 8, "width": box["width"], "height": box["height"] + 16},
        )


def alone(page: Page, scheme: str, failures: list[str]) -> None:
    closed(page, scheme)
    if page.locator(".foot .dot").count():
        failures.append(f"[{scheme}] the footer avatar wears a status with no shared space that has chats")
    foot(page, f"status-foot-none-{scheme}")
    page.locator(".foot .who").click()
    page.locator('[data-level="0"] > .orden-row').first.wait_for(timeout=10_000)
    page.wait_for_timeout(300)
    first = page.evaluate(ROWS, 0)[0]
    if first["label"] != "Account":
        failures.append(f"[{scheme}] the menu starts with {first['label']!r} with no shared space that has chats")
    closed(page, scheme)
    say(f"[{scheme}] no status anywhere without a shared space that has chats")


def look(page: Page, worker: Worker, token: str, status: str, scheme: str, failures: list[str]) -> None:
    worker.request("/v2/me/profile", token, {"availability": status}, method="PUT")
    page.evaluate("() => window.ordenApp.account.reread()")
    wait_for(page, "(want) => window.ordenApp.account.user?.availability === want", f"[{scheme}] {status}", status)
    closed(page, scheme)
    wait_for(page, "(want) => document.querySelector('.foot .dot')?.dataset.status === want", f"[{scheme}] the footer mark {status}", status)
    foot(page, f"status-foot-{status}-{scheme}")
    page.locator(".foot .who").click()
    page.locator('[data-level="0"] > .orden-row').first.wait_for(timeout=10_000)
    page.wait_for_timeout(500)
    box = page.locator('[data-level="0"] > .orden-row').first.bounding_box()
    if box:
        page.mouse.move(box["x"] + 8, box["y"] + box["height"] / 2)
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=4)
    wait_for(page, "() => document.querySelectorAll('[data-level=\"1\"] > .orden-row').length === 4", f"[{scheme}] the status submenu")
    page.wait_for_timeout(250)
    first = page.evaluate(ROWS, 0)[0]
    side = page.evaluate(ROWS, 1)
    order = [status] + [one for one in WORDS if one != status]
    if first["label"] != WORDS[status] or first["paths"] != 1:
        failures.append(f"[{scheme} {status}] the menu's Status row is {first}")
    if [row["label"] for row in side] != [WORDS[one] for one in order]:
        failures.append(f"[{scheme} {status}] the submenu reads {[row['label'] for row in side]}")
    if [row["detail"] for row in side] != [DETAILS.get(one, "") for one in order]:
        failures.append(f"[{scheme} {status}] the submenu says {[row['detail'] for row in side]}")
    for row in [first, *side]:
        if row["paths"] != 1 or row["fill"] != "currentColor" or row["dots"]:
            failures.append(f"[{scheme} {status}] the row {row['label']} draws {row}")
    if len({row["colour"] for row in side}) != 4:
        failures.append(f"[{scheme} {status}] the four marks share colours: {[row['colour'] for row in side]}")
    kinds = page.evaluate(SEPARATED)
    if kinds[:3] != ["button", "hr", "button"]:
        failures.append(f"[{scheme} {status}] the current status is not set apart: {kinds}")
    boxes = [page.locator('[role="menu"]').first.bounding_box(), page.locator(".side").first.bounding_box()]
    held = [one for one in boxes if one]
    left = min(one["x"] for one in held) - 16
    top_edge = min(one["y"] for one in held) - 16
    right = max(one["x"] + one["width"] for one in held) + 16
    bottom = max(one["y"] + one["height"] for one in held) + 16
    if page.evaluate("() => window.ordenApp.theme.current") != scheme:
        failures.append(f"[{scheme} {status}] the page went {page.evaluate('() => window.ordenApp.theme.current')}")
    page.screenshot(
        path=str(SHOTS / f"status-menu-{status}-{scheme}.png"),
        clip={"x": max(0, left), "y": max(0, top_edge), "width": right - max(0, left), "height": bottom - max(0, top_edge)},
    )
    say(f"[{scheme}] {status}: {[row['label'] for row in side]}")


def choosing(page: Page, scheme: str, failures: list[str]) -> None:
    closed(page, scheme)
    painted(page, scheme)
    page.evaluate("() => window.ordenApp.settings.show('account')")
    choice = page.get_by_role("combobox", name="Status", exact=True)
    choice.wait_for(state="visible", timeout=20_000)
    choice.scroll_into_view_if_needed()
    choice.click()
    page.wait_for_timeout(400)
    marks = page.evaluate("() => [...document.querySelectorAll('[role=option] .glyph')].map((one) => getComputedStyle(one).color)")
    if len(set(marks)) != 4:
        failures.append(f"[{scheme}] the Status options wear {marks}")
    box = choice.bounding_box()
    if box:
        page.screenshot(
            path=str(SHOTS / f"status-select-{scheme}.png"),
            clip={"x": box["x"] - 24, "y": box["y"] - 190, "width": box["width"] + 48, "height": 390},
        )
    page.keyboard.press("Escape")
    say(f"[{scheme}] the Status select wears {marks}")


def main() -> int:
    worker = Worker()
    failures: list[str] = []
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account(OWNER)
        member = worker.account(MEMBER)
        worker.request("/v1/me", token, {"name": "Wren Hale"}, method="PATCH")
        space = worker.request("/v1/spaces", token, {"name": "Plans"})["space"]["id"]
        worker.request(f"/v1/spaces/{space}/share/invite", token, {"email": MEMBER, "role": "write"})
        link = worker.waits_for_mail(MEMBER, r"/join/([a-f0-9]+)", "the invitation").group(1)
        worker.request(f"/v1/join/{link}", member, {})
        for scheme in ("light", "dark"):
            worker.request(f"/v2/chats/spaces/{space}", token, {"on": False}, method="PUT")
            page = opened(browser, token, scheme)
            page.evaluate("() => window.ordenApp.account.loadSpaces()")
            wait_for(page, "() => window.ordenApp.account.listed", f"[{scheme}] the spaces")
            alone(page, scheme, failures)
            worker.request(f"/v2/chats/spaces/{space}", token, {"on": True}, method="PUT")
            page.evaluate("() => window.ordenApp.account.loadSpaces()")
            wait_for(page, "() => window.ordenApp.account.statusShown", f"[{scheme}] the status to show")
            for status in ("online", "dnd", "offline"):
                look(page, worker, token, status, scheme, failures)
            choosing(page, scheme, failures)
            page.context.close()
    if failures:
        print("\nFAILED", flush=True)
        for one in failures:
            print(f"  - {one}", flush=True)
        return 1
    print("\nthe status shows only with a shared space that has chats, one coloured mark a row and on the avatar", flush=True)
    return 0


sys.exit(main())
