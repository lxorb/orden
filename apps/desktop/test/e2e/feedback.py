from typing import Any
import harness
import kit
from harness import Drive
from look_kit import command, sides

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
SHEET = "[role=dialog][aria-label='Send feedback']"
WORDS = "The tab strip lost its line under the tabs."
@DRIVE.part(bare=True)
def a_report_reaches_the_worker(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.DESK)
    DRIVE.open(page, origin=WORKER.origin)
    sides(page, "tree")
    sheet = page.locator(SHEET)
    page.locator(".foot button[aria-label='Send feedback']").click()
    DRIVE.check(sheet.locator("button[type=submit]").is_disabled(), "an empty report can be sent")
    sheet.locator("textarea").fill(WORDS)
    sheet.locator("button[type=submit]").click()
    sheet.get_by_text("Report received").wait_for()
    sheet.get_by_role("button", name="Done").click()
    kept = WORKER.query("select user_id, text, version, platform, log from feedback")
    DRIVE.check(len(kept) == 1, f"the Worker keeps {len(kept)} reports, not one")
    one = kept[0]
    DRIVE.check(one["text"] == WORDS and one["user_id"] is None, f"the report is {one['text']!r} from {one['user_id']}")
    DRIVE.check(one["version"] and one["platform"].startswith("web"), f"the report names no build: {one['version']} {one['platform']}")
    DRIVE.check("page loaded" in one["log"], "the report carries no recent log")
    command(page, "Send feedback")
    sheet.get_by_role("button", name="See past requests").click()
    past = sheet.locator(".past a")
    past.wait_for()
    DRIVE.check(WORDS[:20] in past.inner_text(), f"the past request is {past.inner_text()!r}")
    DRIVE.check("/v1/feedback/" in (past.get_attribute("href") or ""), "the past request leads nowhere")
@DRIVE.part(bare=True)
def the_way_from_a_phone(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.PHONE)
    DRIVE.open(page, origin=WORKER.origin)
    sides(page, "tree")
    page.locator("button[data-phone-you]").tap()
    page.locator("[data-pushed=you] [data-phone-feedback]").tap()
    page.locator(f"{SHEET} textarea").wait_for()
raise SystemExit(DRIVE.play("feedback is sent from a desktop and a phone, and the Worker keeps it", start=WORKER.start))
