import kit

from harness import Drive

DRIVE = Drive(__file__)
PASSWORD = "tulip ladder"


def chooses(page, name: str) -> None:
    page.locator('[data-phone-more], [data-note-head] button[aria-label="More"]').first.click()
    page.get_by_role("menuitem", name=name, exact=True).click()


def unlocks(page, password: str) -> None:
    page.locator(".locked input[type=password]").fill(password)
    page.locator(".locked button[type=submit]").click()


FRAMES = """() => new Promise((done) => {
  const shown = [], began = performance.now()
  const look = () => {
    const words = /secret words|Beta|Gamma|Copy picture|1:1/.exec(document.body.innerText)?.[0]
    const picture = [...document.images].find((one) => one.checkVisibility() && one.naturalWidth === 300)
    if (words || picture) shown.push(`${words ?? 'the picture'} at ${Math.round(performance.now() - began)} ms`)
    if (performance.now() - began < 600) requestAnimationFrame(look)
    else done(shown)
  }
  window.dispatchEvent(new Event('orden-left'))
  requestAnimationFrame(look)
})"""


def leaves(page) -> None:
    shown = page.evaluate(FRAMES)
    DRIVE.check(not shown, f"frames after the lock still show {shown[:1]} to {shown[-1:]}")


def protected(page) -> None:
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root")
    kit.put(page, f"{root}/lake.png", kit.png(300, 200), "image/png")
    words = "# Diary\n\nThe secret words.\n\n![Lake](lake.png)\n\n## Beta\n\nb\n\n## Gamma\n\nc\n"
    DRIVE.seed(page, words, "# Plain\n\nSee [[Diary]] here.\n")
    DRIVE.open_note(page, "Diary")
    chooses(page, "Protect")
    fields = page.locator("input[type=password]")
    fields.nth(0).fill(PASSWORD)
    fields.nth(1).fill(PASSWORD)
    page.get_by_role("button", name="Protect", exact=True).click()
    fields.first.wait_for(state="detached")


@DRIVE.part(**kit.TABLET)
def asked_over_it(page) -> None:
    protected(page)
    page.locator(".cm-content", has_text="The secret words.").click()
    page.keyboard.press("Control+Shift+O")
    page.locator("[role=treeitem]", has_text="Beta").first.click(button="right")
    page.get_by_role("menuitem", name="Move").first.click()
    question = page.locator("[role=dialog]", has_text="Move after")
    question.wait_for()
    leaves(page)
    unlocks(page, PASSWORD)
    question.wait_for()


@DRIVE.part(**kit.DESK)
def with_a_password(page) -> None:
    protected(page)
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
    page.locator("[role=menu]").wait_for(state="detached")
    page.locator(".lightbox").wait_for(state="hidden")
    DRIVE.check("Lake" not in page.locator("body").aria_snapshot(), "the hidden picture is still read out")
    unlocks(page, PASSWORD)
    page.locator(".cm-content", has_text="The secret words.").wait_for()
    page.locator(".lightbox img").wait_for()
    page.keyboard.press("Escape")
    page.locator(".lightbox").wait_for(state="detached")
    page.locator(".cm-content img.orden-image").click(button="right")
    page.get_by_role("menuitem", name="Crop", exact=True).click()
    crop = page.get_by_role("dialog", name="Crop")
    crop.get_by_role("radio", name="1:1", exact=True).click()
    leaves(page)
    page.locator(".locked input[type=password]").wait_for()
    crop.wait_for(state="hidden")
    unlocks(page, PASSWORD)
    crop.get_by_role("button", name="Crop", exact=True).click()
    page.locator(".cm-content img.orden-image:not([src*='lake.png'])").wait_for()
    DRIVE.open_note(page, "Plain")
    page.keyboard.down("Control")
    page.locator(".cm-content").get_by_text("Diary").hover()
    page.locator(".orden-note-preview", has_text="The secret words.").wait_for()
    page.keyboard.up("Control")
    leaves(page)
    page.locator(".orden-note-preview").wait_for(state="detached")


raise SystemExit(DRIVE.play("a note is protected with a password, locks with what was open over it, and opens with it"))
