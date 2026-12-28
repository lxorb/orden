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


def leaves(page) -> None:
    page.evaluate("() => window.dispatchEvent(new Event('orden-left'))")


@DRIVE.part(**kit.DESK)
def with_a_password(page) -> None:
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root")
    kit.put(page, f"{root}/lake.png", kit.png(300, 200), "image/png")
    DRIVE.seed(page, "# Diary\n\nThe secret words.\n\n![Lake](lake.png)\n", "# Plain\n\nSee [[Diary]] here.\n")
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
    page.locator(".cm-content img.orden-image").dblclick()
    page.locator(".lightbox img").click(button="right")
    page.get_by_role("menuitem", name="Copy picture").wait_for()
    leaves(page)
    page.locator(".locked input[type=password]").wait_for()
    page.locator(".lightbox, [role=menu]").first.wait_for(state="detached")
    unlocks(page, PASSWORD)
    page.locator(".cm-content", has_text="The secret words.").wait_for()
    DRIVE.open_note(page, "Plain")
    page.keyboard.down("Control")
    page.locator(".cm-content").get_by_text("Diary").hover()
    page.locator(".orden-note-preview", has_text="The secret words.").wait_for()
    page.keyboard.up("Control")
    leaves(page)
    page.locator(".orden-note-preview").wait_for(state="detached")


raise SystemExit(DRIVE.play("a note is protected with a password, locks with what was open over it, and opens with it"))
