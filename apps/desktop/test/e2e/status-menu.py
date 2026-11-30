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
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.locator(".foot .who").wait_for(state="visible", timeout=20_000)
    return page


def look(page: Page, worker: Worker, token: str, status: str, scheme: str, failures: list[str]) -> None:
    worker.request("/v2/me/profile", token, {"availability": status}, method="PUT")
    page.evaluate("() => window.ordenApp.account.reread()")
    wait_for(page, "(want) => window.ordenApp.account.user?.availability === want", f"[{scheme}] {status}", status)
    for _ in range(3):
        if not page.evaluate("() => !!document.querySelector('[role=\"menu\"]')"):
            break
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
    page.mouse.click(5, 5)
    wait_for(page, "() => !document.querySelector('[role=\"menu\"]')", f"[{scheme}] the last menu to close")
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
    page.screenshot(
        path=str(SHOTS / f"status-menu-{status}-{scheme}.png"),
        clip={"x": max(0, left), "y": max(0, top_edge), "width": right - max(0, left), "height": bottom - max(0, top_edge)},
    )
    say(f"[{scheme}] {status}: {[row['label'] for row in side]}")


def main() -> int:
    worker = Worker()
    failures: list[str] = []
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account("status@example.com")
        worker.request("/v1/me", token, {"name": "Wren Hale"}, method="PATCH")
        for scheme in ("light", "dark"):
            page = opened(browser, token, scheme)
            for status in ("online", "dnd", "offline"):
                look(page, worker, token, status, scheme, failures)
            page.context.close()
    if failures:
        print("\nFAILED", flush=True)
        for one in failures:
            print(f"  - {one}", flush=True)
        return 1
    print("\nthe status menu draws one coloured mark a row, the current status first and set apart", flush=True)
    return 0


sys.exit(main())
