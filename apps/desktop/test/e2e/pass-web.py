import harness
import kit
from online_kit import AWAKE, Online

from harness import Drive

DRIVE = Drive(__file__, served=False)
WORKER = Online(DRIVE)
PASSWORD = "tulip ladder seven"
SIDE = ".pass .side"
CORNER = f"{SIDE} [data-region=foot]"
FIELD = "[role=dialog] input[type=email]"
SLOW = 180_000


def enters(page) -> None:
    page.goto(WORKER.origin)
    page.locator(FIELD).wait_for()
    DRIVE.check(not page.locator(".pass").count(), "Pass shows before anybody signed in")
    already = len(WORKER.written())
    page.locator(FIELD).fill("reader@example.com")
    page.locator("[role=dialog] button[type=submit]").click()
    mail = WORKER.waits_for_mail("reader@example.com", r"(\d{3}) ?(\d{3})", "the sign-in code", already)
    page.locator("[role=dialog] input[inputmode=numeric]").first.fill("".join(mail.groups()))
    page.locator(".pass").wait_for()


def unlocks(page) -> None:
    page.locator(".pass", has_text="Pass is locked").wait_for(timeout=SLOW)
    page.locator(".pass input[type=password]").fill(PASSWORD)
    page.get_by_role("button", name="Unlock", exact=True).click()
    page.locator(".pass [data-item]", has_text="Bank").wait_for(timeout=SLOW)


@DRIVE.part(bare=True)
def on_its_own_address(browser) -> None:
    page = DRIVE.page(browser, **kit.DESK)
    enters(page)
    DRIVE.check(page.title() == "Orden Pass", f"the page is called {page.title()!r}")
    page.locator(".pass", has_text="Set up Pass").wait_for(timeout=SLOW)
    for at in range(2):
        page.locator(".pass input[type=password]").nth(at).fill(PASSWORD)
    page.get_by_role("button", name="Continue", exact=True).click()
    page.locator(".pass .code").wait_for(timeout=SLOW)
    page.get_by_role("button", name="I saved it", exact=True).click()
    page.locator(f"{SIDE} .new").click()
    page.get_by_role("menuitem", name="Login", exact=True).click()
    page.get_by_label("Title", exact=True).fill("Bank")
    page.get_by_role("button", name="Create", exact=True).click()
    page.locator(".pass main h2", has_text="Bank").wait_for()
    page.locator(".pass [data-sync=synced]").wait_for(state="attached", timeout=SLOW)
    page.reload()
    unlocks(page)
    lost = harness.lose(page, "**/assets/FeedbackSheet-*.js")
    page.locator(f"{CORNER} button[aria-label='Send feedback']").click()
    page.locator(".reload [role=alert] button").wait_for()
    lost.found()

    late = DRIVE.page(browser, **kit.DESK)
    held, free = [], []
    late.context.route("**/v2/pass/**", lambda route: route.continue_() if free else held.append(route))
    enters(late)
    WORKER.until(late, lambda: held, "Pass to ask for its vaults")
    late.wait_for_timeout(3000)
    DRIVE.check("Set up Pass" not in late.locator("body").inner_text(), "a slow vault offers to set Pass up again")
    free.append(True)
    for route in held:
        route.continue_()
    unlocks(late)

    page.reload()
    unlocks(page)
    page.locator(f"{CORNER} .who").click()
    page.get_by_role("menuitem", name="Sign out").click()
    page.locator(FIELD).wait_for()
    page.locator(".pass").wait_for(state="detached")


raise SystemExit(
    DRIVE.play(
        "Pass has its own address, signs in there and opens the same vaults",
        start=lambda: WORKER.start(upstream="pass.orden.so"),
        args=AWAKE,
    )
)
