import json

import kit
from online_kit import AWAKE, Online

from harness import Drive

DRIVE = Drive(__file__, served=False)
WORKER = Online(DRIVE)
SIGNED_OUT = "!window.ordenApp.account.signedIn"
FACE = """(selector) => {
  const face = document.querySelector(selector)
  return !!face?.complete && face.naturalWidth > 0
}"""


DISK_CLOSES = """() => {
  const never = new Proxy(() => undefined, { get: () => never, set: () => true, apply: () => never })
  IDBDatabase.prototype.transaction = never
  location.reload()
}"""
RELOADS_ONCE_OUT = f"""() => {{
  const {{ removeItem }} = Storage.prototype
  Storage.prototype.removeItem = function (key) {{
    removeItem.call(this, key)
    if (key === 'orden:session') ({DISK_CLOSES})()
  }}
}}"""
RELOADS_AT = f"""(step) => {{
  const {{ setItem }} = Storage.prototype
  const steps = {{
    record: (key, value) => key === 'orden:left-record' && localStorage.getItem(key)?.includes('"/Uni"') && !value.includes('"/Uni"'),
    end: (key) => key === 'orden:sign-outs-owed',
  }}
  Storage.prototype.setItem = function (key, value) {{
    if (!steps[step](key, value)) return setItem.call(this, key, value)
    Storage.prototype.setItem = Storage.prototype.removeItem = () => undefined
    ;({DISK_CLOSES})()
  }}
}}"""
KEPT = """async () => {
  const said = [JSON.stringify(localStorage)]
  const text = (_, one) => (ArrayBuffer.isView(one) ? new TextDecoder().decode(one) : one)
  const done = (ask) => new Promise((go, no) => ((ask.onsuccess = () => go(ask.result)), (ask.onerror = no)))
  for (const { name } of await indexedDB.databases()) {
    const db = await done(indexedDB.open(name))
    for (const store of db.objectStoreNames) said.push(name + JSON.stringify(await done(db.transaction(store).objectStore(store).getAll()), text))
    db.close()
  }
  return said.filter((one) => /lecture \\d|uni \\d/.test(one)).map((one) => one.slice(0, 300))
}"""


def account_page(page) -> None:
    page.evaluate("() => window.ordenApp.settings.show('account')")
    page.get_by_text("Second email").first.wait_for()


def signs_out(page, reloads: str, step: str = "") -> None:
    account_page(page)
    page.evaluate(reloads, step)
    with page.expect_navigation(timeout=60_000):
        page.get_by_role("button", name="Sign out", exact=True).click()


def slowed(page) -> None:
    slow = {"offline": False, "latency": 400, "downloadThroughput": 100_000, "uploadThroughput": 100_000}
    page.context.new_cdp_session(page).send("Network.emulateNetworkConditions", slow)


def asks_to_sign_in(page) -> None:
    page.evaluate("() => (window.ordenApp.account.form.open = true)")


@DRIVE.part(bare=True)
def arrives(browser) -> None:
    page = WORKER.page(browser, **kit.DESK)
    DRIVE.seed(page, "# Written first\n\nbefore there was an account\n")
    here = page.evaluate("() => window.ordenApp.workspace.activeSpace.name")
    [token] = WORKER.people("Ann")
    files = {f"met {at}.md": f"# met {at}\n" for at in range(3)}
    files["Written first.md"] = "before there was an account\n\nand once more elsewhere\n"
    met, _ = WORKER.space(token, here, files)
    WORKER.space(token, "Uni", {f"uni {at}.md": f"# uni {at}\n\nlecture {at}\n" for at in range(6)})
    slowed(page)
    asks_to_sign_in(page)
    WORKER.signs_in(page, "ann@example.com")
    page.get_by_text("This device already has notes.").wait_for(timeout=60_000)
    page.get_by_role("button", name="Merge").click()
    DRIVE.check(not page.evaluate("() => !!document.querySelector('main')?.inert"), "the app is shut while notes arrive")
    WORKER.into(page, "Uni")
    WORKER.opens(page, "uni 5.md")
    WORKER.reads(page, "lecture 5")
    DRIVE.wait_for(page, "window.ordenApp.workspace.notes.length === 6", "all six notes of Uni")
    WORKER.into(page, here)
    both = WORKER.agreed(token, met, page)
    DRIVE.check("before there was an account" in str(both), f"what was written before signing in is not kept: {both}")
    DRIVE.check(all(f"met {at}.md" in both for at in range(3)), f"the account's own notes are gone: {both}")
    signs_out(page, RELOADS_ONCE_OUT)
    page.get_by_role("button", name="Create a space").wait_for()
    left = page.evaluate("() => window.ordenApp.workspace.spaces.map((one) => one.name)")
    DRIVE.check("Uni" not in left, f"signed out, the account's spaces are still here: {left}")
    WORKER.until(page, lambda: not page.evaluate(KEPT), "nothing of the account's notes to be left in the browser")


@DRIVE.part(bare=True)
def cut_short(browser) -> None:
    [token] = WORKER.people("Gus")
    uni, _ = WORKER.space(token, "Uni", {})
    page = WORKER.at(browser, token, "Uni", "")
    WORKER.does(page, "await ws.noteFrom('# Mine\\n\\nmade here\\n', ws.activeSpace.root)")
    before = WORKER.agreed(token, uni, page)
    DRIVE.check(len(before) == 1, f"the only note of the space is not in the account: {before}")
    for step in ("record", "end"):
        signs_out(page, RELOADS_AT, step)
        DRIVE.ready(page)
        WORKER.into(page, "Uni")
        after = WORKER.agreed(token, uni, page)
        DRIVE.check(before == after, f"cut short at its {step}, signing out changed the account: {after}")


def confirms(page, button: str, address: str, field: str) -> None:
    page.get_by_role("button", name=button, exact=True).click()
    page.get_by_label(field, exact=True).fill(address)
    already = len(WORKER.written())
    page.get_by_role("button", name="Send code").click()
    mail = r"(\d{6}) adds this address to your Orden account"
    page.locator('input[aria-label="Code"]').fill(WORKER.waits_for_mail(address, mail, "the code", already).group(1))
    page.get_by_role("button", name="Confirm").click()


@DRIVE.part(bare=True)
def addresses(browser) -> None:
    [token] = WORKER.people("Bea")
    page = WORKER.page(browser, token, service_workers="block", **kit.DESK)
    slowed(page)
    account_page(page)
    for button, address, field in (("Edit second email", "bea@work.example", "Second email"), ("Edit email", "bea@new.example", "New email")):
        already = len(WORKER.written())
        confirms(page, button, address, field)
        WORKER.waits_for_mail("bea@example.com", "Your Orden address was changed", f"the notice of {address}", already)
        page.get_by_text(address).first.wait_for()
    again = WORKER.page(browser, **kit.DESK)
    asks_to_sign_in(again)
    WORKER.signs_in(again, "bea@work.example")
    account_page(again)
    again.get_by_text("bea@new.example").first.wait_for()


@DRIVE.part(bare=True)
def deletes(browser) -> None:
    [token] = WORKER.people("Cara")
    page = WORKER.page(browser, token, **kit.DESK)
    account_page(page)
    already = len(WORKER.written())
    page.get_by_role("button", name="Delete account").click()
    mail = WORKER.waits_for_mail("cara@example.com", r"(\d{6}) deletes your Orden account", "the code", already)
    page.locator('input[aria-label="Code"]').fill(mail.group(1))
    page.get_by_role("button", name="Continue").click()
    page.get_by_text("Signing in before then cancels the deletion").wait_for()
    page.get_by_role("button", name="Delete in 30 days").click()
    DRIVE.wait_for(page, SIGNED_OUT, "the sign-out")
    WORKER.waits_for_mail("cara@example.com", "Your Orden account will be deleted on", "the mail naming the day", already)
    asked = (
        "select delete_after, (select count(*) from sessions where user_id = users.id) as open"
        " from users where email = 'cara@example.com'"
    )
    [row] = WORKER.query(asked)
    DRIVE.check(row["delete_after"] and not row["open"], f"asked to go, the account is {row}")
    asks_to_sign_in(page)
    WORKER.signs_in(page, "cara@example.com")
    page.get_by_text("your account will not be deleted").first.wait_for()
    DRIVE.check(WORKER.query(asked)[0]["delete_after"] is None, "signing in again did not cancel the deletion")


@DRIVE.part(bare=True)
def ended_elsewhere(browser) -> None:
    [token] = WORKER.people("Dora")
    other = WORKER.account("dora@example.com")
    lost = DRIVE.page(browser, **kit.DESK)
    knocks: list[str] = []
    lost.on("websocket", lambda made: knocks.append(made.url) if "/v2/hub" in made.url else None)
    lost.context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(other)})")
    DRIVE.open(lost, origin=WORKER.origin)
    DRIVE.wait_for(lost, "window.ordenApp.account.signedIn", "the other device")
    WORKER.until(lost, lambda: knocks, "the other device's line to the account")
    page = WORKER.page(browser, token, **kit.DESK)
    account_page(page)
    page.get_by_role("button", name="End every other session").click()
    page.get_by_role("button", name="End every other session").wait_for(state="detached")
    before = len(knocks)
    lost.evaluate("() => window.dispatchEvent(new Event('online'))")
    DRIVE.wait_for(lost, SIGNED_OUT, "the other device to be signed out")
    lost.wait_for_timeout(8000)
    again = len(knocks) - before
    DRIVE.check(again <= 3, f"a device signed out asks the account again and again: {again} times")
    DRIVE.check(page.evaluate("() => window.ordenApp.account.signedIn"), "ending the others ended this one too")


@DRIVE.part(bare=True)
def face_and_status(browser) -> None:
    ann, ben = WORKER.people("Eva", "Finn")
    space, _ = WORKER.space(ann, "Plans", {"plan.md": "# Plan\n\nwhat we do\n"})
    WORKER.member(ann, space, ben)
    page = WORKER.at(browser, ann, "Plans", "plan.md")
    DRIVE.check(not page.locator(".foot .dot").count(), "a status shows with nobody to chat with")
    account_page(page)
    page.get_by_role("button", name="Change picture", exact=True).click()
    with page.expect_file_chooser() as chosen:
        page.get_by_role("menuitem", name="Upload picture").click()
    chosen.value.set_files({"name": "face.png", "mimeType": "image/png", "buffer": kit.png(96, 72)})
    page.get_by_role("button", name="Keep", exact=True).click()
    DRIVE.wait_for(page, f"({FACE})('.foot img')", "the picture beside the name")
    page.keyboard.press("Escape")
    WORKER.opens(page, "plan.md")
    other = WORKER.at(browser, ben, "Plans", "plan.md")
    WORKER.meet(page, other)
    WORKER.types(page, " together")
    DRIVE.wait_for(other, f"({FACE})('img.cm-orden-caret-face')", "the picture at the caret in the other window")
    WORKER.chats_on(ann, space)
    page.reload()
    DRIVE.ready(page)
    page.locator(".foot .dot").wait_for()
    page.locator(".foot .who").click()
    page.locator('[data-level="0"] > .orden-row').first.hover()
    page.locator('[data-level="1"] > .orden-row', has_text="Do not disturb").click()
    phone = WORKER.page(browser, ann, **kit.DESK)
    phone.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    phone.locator('.foot .dot[data-status="dnd"]').wait_for()


raise SystemExit(DRIVE.play("an account is entered, changed, left and seen by others", start=WORKER.start, args=AWAKE))
