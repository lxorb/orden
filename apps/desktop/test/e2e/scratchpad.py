import kit

from harness import Drive

DRIVE = Drive(__file__)
PLAN = "# Plan\n\nWhat we are doing this week.\n"
CARD = "[data-scratchpad-card] .cm-content"
ON_TOP = """(() => {
  const box = document.querySelector('[data-scratchpad-card]')?.getBoundingClientRect()
  const at = box?.width && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
  return !!at && !!at.closest('[data-scratchpad-card]')
})()"""


def no_tab(page) -> None:
    tabs = page.evaluate("() => window.ordenApp.workspace.tabs.map((one) => one.name)")
    DRIVE.check(not any("Scratchpad" in one for one in tabs), f"the scratchpad is among the tabs: {tabs}")


def written(page) -> None:
    page.evaluate("() => window.ordenApp.workspace.writesSettled()")
    page.wait_for_timeout(1200)


@DRIVE.part(**kit.DESK)
def beside_the_note(page) -> None:
    DRIVE.seed(page, PLAN)
    DRIVE.open_note(page, "Plan")
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+Shift+X")
    page.locator(CARD).wait_for()
    DRIVE.wait_for(page, "document.activeElement?.closest('[data-scratchpad-card]')", "the keyboard in the scratchpad")
    page.keyboard.type("A thought before it has a home")
    page.keyboard.press("Escape")
    page.locator(CARD).wait_for(state="hidden")
    page.keyboard.type("back in the note ")
    DRIVE.wait_for(page, "window.orden.state.doc.toString().includes('back in the note')", "the keyboard back in the note")
    page.locator('header [data-side-toggle="right"]').click()
    page.locator('[data-tab="scratchpad"]').click()
    page.locator(CARD, has_text="A thought before it has a home").wait_for()
    no_tab(page)
    written(page)
    page.reload()
    DRIVE.ready(page)
    page.locator(CARD, has_text="A thought before it has a home").wait_for()


@DRIVE.part(**kit.PHONE)
def on_a_phone(page) -> None:
    DRIVE.seed(page, PLAN)
    DRIVE.open_note(page, "Plan")
    for make, kind in (("createCanvas", "canvas"), ("createPages", "pages")):
        page.evaluate(f"() => window.ordenApp.workspace.{make}(window.ordenApp.workspace.activeSpace.root, 'Made.{kind}')")
        DRIVE.wait_for(page, f"window.ordenApp.workspace.active?.kind === '{kind}'", f"the {kind} open")
        page.locator(".cluster:visible").first.wait_for()
        DRIVE.phone_scratchpad(page)
        DRIVE.wait_for(page, ON_TOP, f"the scratchpad over the {kind}")
        page.locator("header .title .name", has_text="Scratchpad").wait_for()
        page.locator(CARD).tap()
        page.keyboard.type(f"over the {kind} ")
        page.locator(CARD, has_text=f"over the {kind}").wait_for()
        no_tab(page)
        DRIVE.phone_scratchpad(page)
        page.locator(CARD).wait_for(state="hidden")
        page.locator(".cluster:visible").first.wait_for()
        here = page.evaluate("() => window.ordenApp.workspace.active?.kind")
        DRIVE.check(here == kind, f"putting the scratchpad away left a {here}, not the {kind}")


raise SystemExit(DRIVE.play("the scratchpad comes beside a note, or over it on a phone, and keeps its words"))
