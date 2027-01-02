import time
from typing import Any
import harness
import kit
from harness import Drive
from tree_kit import SPACES, about, go, row, spaces

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
HERE = "window.ordenApp.workspace.spaces.find((one) => one.name === 'Plans')"
PANE = '[role="region"][aria-label="Settings"] .pane'
ROLES = {"admin": ("write", 1), "writer": ("write", 0), "reader": ("read", 0), "sam": ("write", 0)}
TOKENS: dict[str, str] = {}
def address(who: str) -> str:
    return f"{who}@example.com"
def start() -> None:
    WORKER.start()
    for who in ("owner", *ROLES):
        TOKENS[who] = WORKER.account(address(who))
    space = WORKER.request("/v1/spaces", TOKENS["owner"], {"name": "Plans"})["space"]["id"]
    WORKER.request(f"/v1/spaces/{space}/notes", TOKENS["owner"], {"path": "Huts.md", "content": "# Huts\n"})
    now = int(time.time() * 1000)
    rows = "".join(
        "insert into space_members (space_id, email, item, role, admin, joined_at, created_at)"
        f" values ('{space}', '{address(who)}', '', '{role}', {admin}, {now}, {now});"
        for who, (role, admin) in ROLES.items()
    )
    WORKER.stop()
    WORKER.sql(
        f"{rows} insert into guests (id, name, created_at) values ('guest1', 'Windows wren', {now});"
        "insert into guest_members (space_id, guest_id, item, role, joined_at, created_at)"
        f" values ('{space}', 'guest1', '', 'write', {now}, {now});"
    )
    WORKER.start()
def opened(browser: Any, who: str) -> Any:
    page = WORKER.page(browser, TOKENS[who], **kit.DESK)
    DRIVE.wait_for(page, HERE, f"the shared space for the {who}", 60)
    return page
def section(page: Any, name: str) -> Any:
    page.evaluate(f"() => window.ordenApp.settings.show('{name}', {HERE}.root)")
    return page.locator(PANE)
def person(page: Any, who: str) -> Any:
    return section(page, "members").locator(".row.person", has_text=who)
def offered(page: Any, who: str, *want: str) -> None:
    person(page, who).get_by_role("combobox", name="Role").click()
    choices = page.get_by_role("listbox", name="Role").get_by_role("option")
    choices.first.wait_for()
    found = {one.strip() for one in choices.all_text_contents()}
    DRIVE.check(found == set(want), f"{who} may be made {found}")
    page.keyboard.press("Escape")
    page.get_by_role("listbox", name="Role").wait_for(state="detached")
def made(page: Any, who: str, label: str) -> None:
    person(page, who).get_by_role("combobox", name="Role").click()
    page.get_by_role("listbox", name="Role").get_by_role("option", name=label).click()
    page.get_by_role("listbox", name="Role").wait_for(state="detached")
def member(who: str) -> list[dict[str, Any]]:
    return WORKER.query(f"select role, admin from space_members where email = '{address(who)}'")
@DRIVE.part(bare=True)
def owner(browser) -> None:
    page = opened(browser, "owner")
    about(page, "Plans")
    page.get_by_role("menuitem", name="Settings", exact=True).click()
    page.locator(PANE).wait_for()
    page.locator(SPACES).wait_for(state="detached")
    page.locator(PANE).get_by_role("button", name="Edit name").wait_for()
    page.locator(PANE).get_by_role("button", name="Choose an icon").click()
    page.locator('[role="dialog"][aria-label="Choose an icon"]').wait_for()
    page.keyboard.press("Escape")
    person(page, address("owner")).locator(".fixed").wait_for()
    offered(page, address("writer"), "Can view", "Can edit", "Admin", "Remove")
    offered(page, "Windows wren", "Can view", "Can edit", "Remove")
    made(page, address("sam"), "Admin")
    DRIVE.wait_for(page, "[...document.querySelectorAll('.row.person')].some((one) => /sam@.*Admin/s.test(one.textContent))", "Sam an admin")
    DRIVE.check(member("sam") == [{"role": "write", "admin": 1}], f"the account does not hold Sam as an admin: {member('sam')}")
    made(page, address("sam"), "Remove")
    person(page, address("sam")).wait_for(state="detached")
    DRIVE.check(member("sam") == [], "a removed member still has the space")
@DRIVE.part(bare=True)
def members(browser) -> None:
    for who, name, icon, roles in (("admin", True, True, True), ("writer", False, True, False), ("reader", False, False, False)):
        page = opened(browser, who)
        spaces(page)
        page.locator(f"{SPACES} .orden-row-line").filter(has_text="Plans").locator(".shared").wait_for()
        page.keyboard.press("Escape")
        general = section(page, "space")
        choose = general.get_by_role("button", name="Choose an icon")
        choose.wait_for()
        DRIVE.check((general.get_by_role("button", name="Edit name").count() > 0) == name, f"the {who} may rename the space, or may not and should")
        DRIVE.check(choose.is_enabled() == icon, f"the {who} may choose its icon, or may not and should")
        role = person(page, "Windows wren").get_by_role("combobox", name="Role")
        role.wait_for()
        DRIVE.check(role.is_enabled() == roles, f"the {who} may change roles, or may not and should")
        page.evaluate("() => { window.ordenApp.settings.open = false }")
        go(DRIVE, page, "Plans")
        row(page, "Huts.md").click(timeout=60_000)
        page.locator("[data-strip] .tab", has_text="Huts").click(button="right")
        said = page.locator(".menu [role=menuitem] .orden-row-label")
        said.first.wait_for()
        acts = [one.strip() for one in said.all_inner_texts()]
        for act in ("Archive", "Delete"):
            DRIVE.check((act in acts) == (who != "reader"), f"the {who} is offered {acts} for a note of the space")
raise SystemExit(DRIVE.play("a shared space's settings let each member do what the role allows", start=start))
