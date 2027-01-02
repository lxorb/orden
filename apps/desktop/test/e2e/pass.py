import json

import harness
import kit
import look_kit
from online_kit import AWAKE, Online

from harness import Drive

DRIVE = Drive(__file__, served=False)
BUDGET = 1800
WORKER = Online(DRIVE)
PASSWORD = "tulip ladder seven"
SECRET = "hunter2-Very-Secret"
ADDRESS = "a.person.with.a.very.long.first.and.last.name@post.department-of-long-names.university.example"
INK = "(one) => getComputedStyle(one).color"
SIDE = ".pass .side"
SLOW = 180_000
ON = "localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-pass']))"


def opened(browser, token: str = "", relocks: bool = False, **options):
    page = DRIVE.page(browser, **(options or kit.DESK))
    page.add_init_script(ON)
    if relocks:
        page.add_init_script("localStorage.setItem('orden:pass-settings', JSON.stringify({ relockAfter: 1 }))")
    if token:
        page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    DRIVE.open(page, origin=WORKER.origin)
    if token:
        DRIVE.wait_for(page, "window.ordenApp.account.signedIn", "the account")
    if relocks:
        page.clock.install()
    page.keyboard.press("Control+Alt+v")
    return page


def sets_up(page) -> None:
    page.locator(".pass", has_text="Set up Pass").wait_for(timeout=SLOW)
    for at in range(2):
        page.locator(".pass input[type=password]").nth(at).fill(PASSWORD)
    page.get_by_role("button", name="Continue", exact=True).click()
    page.locator(".pass .code").wait_for(timeout=SLOW)
    key = "".join(one for one in page.locator(".pass .code").inner_text() if one.isalnum())
    DRIVE.check(len(key) >= 20, f"the recovery key is short: {key!r}")
    page.get_by_role("button", name="I saved it", exact=True).click()
    page.locator(".pass .code").wait_for(state="detached")


def unlocks(page, password: str = PASSWORD) -> None:
    page.locator(".pass input[type=password]").fill(password)
    page.get_by_role("button", name="Unlock", exact=True).click()


def item(page, title: str):
    return page.locator(".pass [data-item]", has_text=title)


def fills_login(page, title: str) -> None:
    page.get_by_label("Title", exact=True).fill(title)
    page.get_by_label("Email or username", exact=True).fill(ADDRESS)
    page.locator(".pass main input[type=password]").first.fill(SECRET)
    page.get_by_role("button", name="Create", exact=True).click()
    page.locator(".pass main h2", has_text=title).wait_for()
    cut = page.locator(".pass [data-field=Email] .value").evaluate("(one) => one.scrollWidth > one.clientWidth")
    DRIVE.check(not cut, "a long address is cut in the view of its item")


def makes_login(page, title: str) -> None:
    new = page.locator(f"{SIDE} .new")
    ink = new.evaluate(INK)
    new.click()
    login = page.get_by_role("menuitem", name="Login", exact=True)
    login.wait_for()
    look_kit.still(page)
    DRIVE.check(new.evaluate(INK) == ink, "the words of New item change colour while its menu is open")
    login.click()
    fills_login(page, title)


def reads_secret(page) -> None:
    field = page.locator(".pass [data-field='Password']")
    DRIVE.check(SECRET not in field.inner_text(), "the password shows before Show is pressed")
    field.locator("[aria-pressed]").click()
    DRIVE.check(SECRET in field.inner_text(), "Show does not show the password")


def locked(page) -> None:
    page.locator(".pass", has_text="Pass is locked").wait_for(timeout=SLOW)


@DRIVE.part(bare=True)
def a_vault(browser) -> None:
    page = opened(browser)
    sets_up(page)
    makes_login(page, "Bank of Tests")
    makes_login(page, "Mail")
    page.locator(".pass input[type=search]").fill("bank")
    item(page, "Mail").wait_for(state="detached")
    item(page, "Bank of Tests").click()
    reads_secret(page)
    page.locator(".pass input[type=search]").fill("")
    page.locator(f"{SIDE} .foot button", has_text="Lock").click()
    locked(page)
    DRIVE.check("Bank of Tests" not in page.locator(".pass").inner_text(), "the lock screen shows an item")
    unlocks(page, "not the password")
    page.locator(".pass [role=alert]").wait_for(timeout=SLOW)
    unlocks(page)
    item(page, "Bank of Tests").click(timeout=SLOW)
    page.locator(".pass main").get_by_role("button", name="More", exact=True).click()
    page.get_by_role("menuitem", name="Move to trash", exact=True).click()
    item(page, "Bank of Tests").wait_for(state="detached")
    page.locator(f"{SIDE} button", has_text="Trash").click()
    item(page, "Bank of Tests").click()
    page.locator(".pass main").get_by_role("button", name="Restore", exact=True).click()
    page.locator(f"{SIDE} button", has_text="All items").click()
    item(page, "Bank of Tests").wait_for()
    page.locator(f"{SIDE} .vault-row").first.hover()
    page.locator(f"{SIDE} .vault-row .more").first.click()
    page.locator(".menu [role=menuitem]").first.wait_for()
    page.mouse.move(900, 500)
    page.keyboard.press("Escape")
    page.locator(".menu").wait_for(state="detached")
    DRIVE.wait_for(page, "document.activeElement?.matches('.vault-row > .more')", "the focus back on the vault's options")
    page.reload()
    DRIVE.ready(page)
    page.keyboard.press("Control+Alt+v")
    locked(page)
    unlocks(page)
    item(page, "Bank of Tests").click(timeout=SLOW)
    reads_secret(page)


def turns(page, on: bool) -> None:
    harness.experimental_on(page)
    switch = page.locator('[role=switch][aria-label="Password manager"]')
    if (switch.get_attribute("aria-checked") == "true") != on:
        switch.click()
    page.locator(f'[role=switch][aria-label="Password manager"][aria-checked="{str(on).lower()}"]').wait_for()
    page.evaluate("() => (window.ordenApp.settings.open = false)")


def not_there(page) -> None:
    page.keyboard.press("Control+Alt+v")
    DRIVE.settled(page)
    DRIVE.check(not page.locator(".pass").count(), "Pass opens while it is turned off")


@DRIVE.part(bare=True)
def off_and_on(browser) -> None:
    page = WORKER.page(browser, **kit.DESK)
    not_there(page)
    turns(page, True)
    page.keyboard.press("Control+Alt+v")
    sets_up(page)
    makes_login(page, "Kept through off")
    turns(page, False)
    not_there(page)
    turns(page, True)
    page.keyboard.press("Control+Alt+v")
    locked(page)
    unlocks(page)
    item(page, "Kept through off").wait_for(timeout=SLOW)


def goes_away(page, asking: str) -> None:
    page.evaluate("() => window.dispatchEvent(new Event('blur'))")
    page.clock.fast_forward("01:10")
    locked(page)
    left = f"![...document.querySelectorAll('[role={asking}]')].some((one) => one.checkVisibility())"
    DRIVE.wait_for(page, left, f"the {asking} to go with the lock")


@DRIVE.part(bare=True)
def a_file_attached_without_the_network(browser) -> None:
    page = opened(browser)
    sets_up(page)
    makes_login(page, "Mail")
    page.locator(".pass main").get_by_role("button", name="Edit", exact=True).click()
    attach = page.get_by_role("button", name="Attach file")
    attach.wait_for()
    page.wait_for_load_state("networkidle")
    page.context.route("**/assets/*", lambda route: route.abort("internetdisconnected"))
    with page.expect_file_chooser() as chooser:
        attach.click()
    chooser.value.set_files({"name": "words.txt", "mimeType": "text/plain", "buffer": b"words"})
    page.get_by_role("button", name="Save", exact=True).click()
    page.locator(f"{SIDE} .foot button", has_text="Lock").click()
    locked(page)
    unlocks(page)
    item(page, "Mail").click(timeout=SLOW)
    page.locator(".pass main", has_text="words.txt").wait_for()


@DRIVE.part(bare=True)
def locked_while_away(browser) -> None:
    page = opened(browser, relocks=True)
    sets_up(page)
    makes_login(page, "Quiet bank")
    page.locator(".pass main").get_by_role("button", name="Edit", exact=True).click()
    page.get_by_label("Title", exact=True).fill("Quiet bank II")
    page.get_by_role("button", name="Save", exact=True).click()
    page.locator(".pass main h2", has_text="Quiet bank II").wait_for()
    more = page.locator(".pass main").get_by_role("button", name="More", exact=True)
    more.click()
    page.get_by_role("menuitem", name="History", exact=True).click()
    page.get_by_role("button", name="Clear history", exact=True).click()
    page.locator("[role=dialog]", has_text="Clear the history?").first.wait_for()
    goes_away(page, "dialog")
    page.evaluate("() => window.dispatchEvent(new Event('focus'))")
    unlocks(page)
    item(page, "Quiet bank").wait_for(timeout=SLOW)
    DRIVE.check(not page.locator("[role=dialog]").count(), "a question came back without the sheet it was asked in")
    page.get_by_role("button", name="New vault", exact=True).click()
    name = page.get_by_role("textbox", name="Name", exact=True)
    name.fill("Harbour")
    goes_away(page, "dialog")
    DRIVE.check("New vault" not in page.locator("body").aria_snapshot(), "a hidden sheet is read out")
    page.evaluate("() => window.dispatchEvent(new Event('focus'))")
    unlocks(page)
    name.wait_for(timeout=SLOW)
    DRIVE.check(name.input_value() == "Harbour", "the name typed before the lock is gone")
    page.get_by_role("button", name="Cancel", exact=True).click()
    item(page, "Quiet bank").click(timeout=SLOW)
    more.click()
    page.locator("[role=menu]").first.wait_for()
    goes_away(page, "menu")


def column(page, name: str) -> None:
    alone = f"""['side', 'list', 'item'].every((one) =>
      !!document.querySelector(`.pass .column.${{one}}`)?.checkVisibility() === (one === '{name}'))"""
    DRIVE.wait_for(page, alone, f"only the {name} on the phone")


@DRIVE.part(bare=True)
def back_on_a_phone(browser) -> None:
    page = opened(browser, **kit.PHONE)
    sets_up(page)
    column(page, "list")
    page.get_by_role("button", name="New login", exact=True).click()
    fills_login(page, "Pocket")
    page.go_back()
    column(page, "list")
    item(page, "Pocket").click()
    column(page, "item")
    page.locator("[data-phone-back]").click()
    column(page, "list")
    page.locator(".pass .column.list").get_by_role("button", name="Vaults", exact=True).click()
    column(page, "side")
    page.evaluate("() => window.ordenApp.fullscreen.enter(window.ordenApp.workspace.panes)")
    page.locator('button.leave[aria-label="Leave fullscreen"]').wait_for()
    DRIVE.settled(page)
    new, leave = (page.locator(one).bounding_box() for one in (f"{SIDE} .new", "button.leave"))
    DRIVE.check(new["x"] + new["width"] <= leave["x"], f"New item reaches under Leave fullscreen: {new}, {leave}")
    page.evaluate("() => window.ordenApp.fullscreen.leave()")
    page.locator('button.leave').wait_for(state="detached")
    page.locator(".pass .column.side").get_by_role("button", name="Settings", exact=True).first.click()
    page.locator(".pass .settings").first.wait_for()
    rows = page.locator(".pass .settings .orden-setting").evaluate_all("(all) => all.map((one) => one.offsetHeight)")
    DRIVE.check(rows and min(rows) >= 48, f"the rows of the settings are {rows} px high on a phone")
    page.go_back()
    column(page, "list")
    item(page, "Pocket").wait_for()


def comes(page, selector: str, words: str = "") -> None:
    page.locator(selector, has_text=words).first.wait_for(timeout=SLOW)


@DRIVE.part(bare=True)
def shared(browser) -> None:
    ada, bob = (opened(browser, token) for token in WORKER.people("Ada", "Bob"))
    for page in (ada, bob):
        sets_up(page)
        comes(page, ".pass [data-sync=synced]")
    ada.locator(f"{SIDE} button", has_text="New vault").click()
    sheet = ada.locator("[role=dialog]")
    sheet.locator("input[aria-label=Name]").fill("Family")
    ada.get_by_role("button", name="Create vault", exact=True).click()
    ada.locator(f"{SIDE} [data-vault]", has_text="Family").wait_for()
    makes_login(ada, "Family bank")
    comes(ada, ".pass [data-sync=synced]")

    ada.locator(f"{SIDE} [data-vault]", has_text="Family").click(button="right")
    ada.get_by_role("menuitem", name="Share", exact=True).click()
    sheet.locator("input[type=email]").fill("bob@example.com")
    code = sheet.locator("[data-safety] code")
    code.wait_for()
    DRIVE.check(len(code.inner_text().replace(" ", "")) == 32, f"the safety code reads {code.inner_text()!r}")
    sheet.get_by_role("button", name="Codes match", exact=True).click()
    sheet.locator("[data-matched]").wait_for()
    ada.get_by_role("button", name="Invite", exact=True).click()
    sheet.locator("[data-state=pending]").wait_for()
    ada.keyboard.press("Escape")

    comes(bob, f"{SIDE} [data-invites]", "1")
    DRIVE.check(not bob.locator(f"{SIDE} [data-vault]", has_text="Family").count(), "a vault is in before Accept")
    bob.locator(f"{SIDE} button", has_text="Shared with me").click()
    invite = bob.locator("[data-invite]", has_text="Family")
    said = invite.inner_text()
    DRIVE.check("ada@example.com" in said, f"the invitation does not say who sent it: {said!r}")
    invite.get_by_role("button", name="Accept", exact=True).click()
    comes(bob, f"{SIDE} [data-vault]", "Family")
    bob.locator(f"{SIDE} [data-vault]", has_text="Family").click()
    comes(bob, ".pass [data-item]", "Family bank")
    item(bob, "Family bank").click()
    reads_secret(bob)

    ada.locator(f"{SIDE} [data-vault]", has_text="Family").click(button="right")
    ada.get_by_role("menuitem", name="Share", exact=True).click()
    sheet.get_by_role("button", name="Safety code", exact=True).wait_for()
    wide = ada.viewport_size
    for width in (wide["width"], 390, 320, wide["width"]):
        ada.set_viewport_size({"width": width, "height": wide["height"]})
        look_kit.still(ada)
        over = ada.evaluate(look_kit.OVER)
        DRIVE.check(not over, f"the controls of a member leave their row, part, or squeeze the name at {width} px: {over}")
    ada.keyboard.press("Escape")
    sheet.wait_for(state="detached")

    item(ada, "Family bank").click()
    ada.locator(".pass main").get_by_role("button", name="More", exact=True).click()
    ada.get_by_role("menuitem", name="Share", exact=True).click()
    ada.get_by_role("menuitem", name="Create secure link", exact=True).click()
    ada.get_by_role("button", name="Create", exact=True).click()
    ada.locator("[data-link-url]").wait_for()
    link = ada.locator("[data-link-url]").input_value()
    stranger = DRIVE.page(browser, **kit.DESK)
    stranger.goto(link)
    stranger.locator(".link-card .link-title", has_text="Family bank").wait_for()
    DRIVE.check("#" in link and "#" not in stranger.url, "the link's key stays in the address")
    field = stranger.locator(".link-field", has_text="Password")
    DRIVE.check(SECRET not in field.inner_text(), "the link shows the password before Show")
    field.get_by_role("button", name="Show", exact=True).click()
    DRIVE.check(SECRET in field.inner_text(), "the link does not show the password")


raise SystemExit(DRIVE.play("Pass keeps, locks and shares what is in it", start=WORKER.start, args=AWAKE))
