import kit

from harness import Drive

DRIVE = Drive(__file__)
PASSWORD = "tulip ladder"


def chooses(page, name: str) -> None:
    page.locator('[data-note-head] button[aria-label="More"]').click()
    page.get_by_role("menuitem", name=name, exact=True).click()


def unlocks(page, password: str) -> None:
    page.locator(".locked input[type=password]").fill(password)
    page.locator(".locked button[type=submit]").click()


@DRIVE.part(**kit.DESK)
def with_a_password(page) -> None:
    DRIVE.seed(page, "# Diary\n\nThe secret words.\n")
    DRIVE.open_note(page, "Diary")
    chooses(page, "Protect")
    fields = page.locator("input[type=password]")
    fields.nth(0).fill(PASSWORD)
    fields.nth(1).fill(PASSWORD)
    page.get_by_role("button", name="Protect", exact=True).click()
    fields.first.wait_for(state="detached")
    chooses(page, "Lock with password")
    page.locator(".locked input[type=password]").wait_for()
    DRIVE.check("secret words" not in page.locator("body").inner_text(), "the locked note shows its words")
    unlocks(page, "wrong")
    page.locator(".locked [role=alert]").wait_for()
    unlocks(page, PASSWORD)
    page.locator(".cm-content", has_text="The secret words.").wait_for()


raise SystemExit(DRIVE.play("a note is protected with a password, locks, and opens with it"))
