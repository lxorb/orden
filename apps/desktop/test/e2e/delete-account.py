from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
ORIGIN = harness.worker_origin()
PERSON = "leaving@example.com"
def sign_in(page: Page, worker: harness.Worker) -> None:
    page.evaluate("() => (window.ordenApp.account.open = true)")
    page.locator("input[type=email]").fill(PERSON)
    already = len(worker.written())
    page.get_by_role("button", name="Continue").click()
    mailed = worker.waits_for_mail(
        PERSON, r"(\d{6}) is your Orden code", "the sign-in code", already
    ).group(1)
    page.locator(".digits input").first.fill(mailed)
    DRIVE.wait_for(page, "() => !!window.ordenApp.account.accountToken", "the session")
    keep = page.get_by_role("button", name="Keep them")
    try:
        keep.wait_for(timeout=8_000)
        keep.click()
    except Exception:  # noqa: BLE001 - nothing here to ask about is an answer too
        pass
    say("signed in with the mailed code alone")
def drive(browser: Browser) -> None:
    worker = harness.Worker(DRIVE)
    worker.start()
    worker.account(PERSON)
    worker.query(f"update users set totp_secret = 'sealed', totp_at = 1 where email = '{PERSON}'")
    say("the account once had a second factor")
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 820}, color_scheme=scheme)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        DRIVE.wait_for(page, "() => !!window.ordenApp", "the app")
        sign_in(page, worker)
        page.evaluate("() => window.ordenApp.settings.show('account')")
        page.get_by_role("button", name="Delete account").click()
        already = len(worker.written())
        mailed = worker.waits_for_mail(
            PERSON, r"(\d{6}) deletes your Orden account", "the code that deletes", already
        ).group(1)
        say(f"[{scheme}] the mail that deletes says {mailed}")
        code = page.locator('input[aria-label="Code"]')
        code.wait_for(timeout=10_000)
        if page.locator('input[autocomplete="one-time-code"]').count() != 1:
            wrong(f"[{scheme}] the pane asks for more than the mailed code")
        code.scroll_into_view_if_needed()
        shot(page, f"pane-{scheme}")
        if scheme == "dark":
            page.get_by_role("button", name="Cancel").first.click()
            page.context.close()
            continue
        code.fill(mailed)
        page.get_by_role("button", name="Continue").click()
        page.get_by_text("Signing in before then cancels the deletion").wait_for(timeout=10_000)
        shot(page, "sure")
        page.get_by_role("button", name="Delete in 30 days").click()
        DRIVE.wait_for(page, "() => !window.ordenApp.account.accountToken", "signed out")
        say("asked, and signed out")
        worker.waits_for_mail(
            PERSON, r"Your Orden account will be deleted on", "the mail naming the day", already
        )
        held = worker.query(f"select delete_after from users where email = '{PERSON}'")
        if not held or not held[0].get("delete_after"):
            wrong("the account is not marked with a day to be deleted on")
        if worker.query("select count(*) as n from sessions")[0].get("n"):
            wrong("a session outlived the request")
        page.evaluate("() => window.ordenApp.settings.show('account')")
        page.get_by_text("cancels the deletion").first.wait_for(timeout=10_000)
        if not page.get_by_text(PERSON).count():
            wrong("the account page does not name the account that is leaving")
        shot(page, "pending")
        page.keyboard.press("Escape")
        sign_in(page, worker)
        page.get_by_text("your account will not be deleted").wait_for(timeout=10_000)
        page.wait_for_timeout(800)
        shot(page, "cancelled")
        held = worker.query(f"select delete_after from users where email = '{PERSON}'")
        if not held or held[0].get("delete_after") is not None:
            wrong("signing in did not cancel the deletion")
        else:
            say("signing in kept the account, and said so")
        page.context.close()
raise SystemExit(DRIVE.run(drive, "an account that once had a second factor deletes itself"))
