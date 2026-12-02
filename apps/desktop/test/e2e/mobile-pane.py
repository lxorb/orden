from playwright.sync_api import Browser, Page
from harness import Drive
from settling import LANDED

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
LISTED = """
() => [...document.querySelectorAll('[role="region"][aria-label="Settings"] nav button.item')]
  .map((one) => one.innerText.trim())
"""
ROWS = """
() => [...document.querySelectorAll('[data-pushed=you] .orden-row.next .orden-row-label')]
  .map((one) => one.innerText.trim())
"""
SLID = """
() => [...document.querySelectorAll('[role="region"][aria-label="Settings"] :is(.card, .group)')]
  .filter((one) => one.checkVisibility())
  .filter((one) => {
    one.scrollTop = 99
    const slid = one.scrollTop > 0
    one.scrollTop = 0
    return slid
  })
  .map((one) => `${one.className.split(' ')[0]} ${one.scrollHeight - one.clientHeight}px: ${one.innerText.slice(0, 40)}`)
"""
def listed(page: Page) -> list[str]:
    page.evaluate("() => { window.ordenApp.settings.show('general'); window.ordenApp.settings.listing = true }")
    wait_for(page, "() => !!document.querySelector('[role=\"region\"][aria-label=\"Settings\"] nav button')",
             "the settings' sections")
    wait_for(page, f"() => {LANDED}", "the settings' sheets")
    return page.evaluate(LISTED)
def laptop(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820})
    DRIVE.open(page)
    sections = listed(page)
    say(f"[laptop] sections: {sections}")
    if "Mobile" in sections:
        wrong("[laptop] a Mobile section is offered (#2581)")
    if "Shortcuts" not in sections:
        wrong("[laptop] the other sections went with it")
    DRIVE.shot(page, "laptop")
    page.context.close()
def phone(browser: Browser) -> None:
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        user_agent=PHONE_AGENT,
        has_touch=True,
        is_mobile=True,
    )
    page = context.new_page()
    DRIVE.open(page)
    page.evaluate("() => window.ordenApp.settings.show()")
    wait_for(page, "() => document.querySelectorAll('[data-pushed=you] .orden-row').length > 8", "the Settings page")
    page.wait_for_timeout(500)
    sections = page.evaluate(ROWS)
    say(f"[phone] sections: {sections}")
    if "Mobile" in sections:
        wrong("[phone] a Mobile section is offered (#2581)")
    if "Editor" not in sections:
        wrong("[phone] the other sections went with it")
    DRIVE.shot(page, "phone")
    for at, name in enumerate(sections):
        page.locator("[data-pushed=you] .orden-row.next").nth(at).tap()
        wait_for(page, "() => !!document.querySelector('[data-pushed^=settings] [role=region]')", name)
        wait_for(page, f"() => {LANDED}", "the settings' sheets")
        page.wait_for_timeout(400)
        slid = page.evaluate(SLID)
        if slid:
            wrong(f"[phone] a card in {name} slides inside its frame: {slid}")
        wide = page.evaluate("() => document.documentElement.scrollWidth - innerWidth")
        if wide > 0:
            wrong(f"[phone] {name} is {wide}px wider than the phone")
        page.evaluate("() => window.ordenApp.settings.back()")
        wait_for(page, "() => !document.querySelector('[data-pushed^=settings]')", f"back from {name}")
    context.close()
def drive(browser: Browser) -> None:
    laptop(browser)
    phone(browser)
raise SystemExit(DRIVE.run(drive, "no Mobile section on a laptop or a phone, and no card slides inside its frame"))
