import hashlib
import json
import re
import sys
import time
import uuid
from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say = DRIVE.say
SHOTS = DRIVE.shots
ORIGIN = harness.worker_origin()
OWNER = "owner@example.com"
WRITER = "writer@example.com"
ALONE = "alone@example.com"
LATER = "later@example.com"
BY_LINK = "bylink@example.com"
BY_LINK_TOO = "bylinktoo@example.com"
ASKING = "asking@example.com"
SPACE = "Notes"
NOTE = "together.md"
OPENING = "# Together\n\nthe first line\n"
SOLO = "Solo"
ITEM = "one.md"
ITEM_OPENING = "# One note\n\nshared on its own\n"
ITEM_CANVAS = "board.canvas"
ITEM_CANVAS_FILE = '{"orden":{"version":1},"nodes":[],"edges":[]}'
PHONE = {"width": 390, "height": 844}
THUMB = {
    "viewport": PHONE,
    "has_touch": True,
    "is_mobile": True,
    "user_agent": (
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
        " Chrome/131.0.0.0 Mobile Safari/537.36"
    ),
}
PATIENCE = 40
ROWS_ONE_LINE = """(root) => {
  const rows = [...root.querySelectorAll('.row.person')]
  const wrong = rows.flatMap((row) => {
    const items = [...row.children]
      .flatMap((one) => (getComputedStyle(one).display === 'contents' ? [...one.children] : [one]))
      .map((one) => one.getBoundingClientRect())
      .filter((one) => one.width && one.height)
    const box = row.getBoundingClientRect()
    const said = []
    items.forEach((one, at) => {
      const before = items[at - 1]
      if (!before) return
      if (one.left < before.right - 1) said.push('runs out of order')
      if (one.top >= before.bottom || one.bottom <= before.top) said.push('breaks onto another line')
    })
    if (items.length < 3) said.push(`holds ${items.length} parts`)
    else if (box.right - items[items.length - 1].right > 24) said.push('leaves its role off the right')
    return said.length ? [`${row.innerText.replace(/\\s+/g, ' ').trim()}: ${[...new Set(said)].join(', ')}`] : []
  })
  return { rows: rows.length, wrong }
}"""
request = harness.request
class Worker(harness.Worker):
    def __init__(self) -> None:
        super().__init__(DRIVE)
    def account(self, email: str) -> str:
        token = uuid.uuid4().hex + uuid.uuid4().hex
        digest = hashlib.sha256(token.encode()).hexdigest()
        now = int(time.time() * 1000)
        user = str(uuid.uuid4())
        self.sql(
            f"insert into users (id, email, name, created_at)"
            f" values ('{user}', '{email}', 'Emil', {now});"
            + harness.session_row(digest, user, now)
        )
        return token
def wait_for(page: Page, script: str, what: str, patience: int = PATIENCE):
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script)
        if answer:
            return answer
        page.wait_for_timeout(50)
    raise SystemExit(f"gave up waiting for {what}")
def note_console(label: str, message) -> None:
    if message.type in ("error", "warning"):
        say(f"[{label}] {message.type}: {message.text[:200]}")
def fresh(
    browser: Browser,
    label: str,
    at: str = ORIGIN,
    token: str | None = None,
    viewport: dict | None = None,
    device: dict | None = None,
) -> Page:
    context = browser.new_context(**(device or {"viewport": viewport or {"width": 1180, "height": 760}}))
    context.grant_permissions(["clipboard-read", "clipboard-write"], origin=ORIGIN)
    if token:
        context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("console", lambda message: note_console(label, message))
    page.on("pageerror", lambda error: say(f"[{label}] page error: {error}"))
    page.goto(at, wait_until="domcontentloaded")
    wait_for(page, "() => !!window.ordenApp", f"[{label}] the app to start")
    return page
def words(page: Page) -> str:
    return page.evaluate(
        "() => { window.ordenApp.workspace.flush(); return window.ordenApp.workspace.active?.doc ?? '' }"
    )
def joined(page: Page, label: str, space_id: str, role: str) -> str:
    wait_for(
        page,
        "() => (window.ordenApp.account.spaces.find("
        f"  (one) => one.id === {json.dumps(space_id)}"
        f") ?? {{}}).role === {json.dumps(role)}",
        f"[{label}] the shared space to arrive at {role}",
    )
    return wait_for(
        page,
        "() => {"
        "  const space = window.ordenApp.workspace.spaces.find("
        f"    (one) => window.ordenApp.sync.remoteIdFor(one.root) === {json.dumps(space_id)});"
        "  return space ? space.name : null"
        "}",
        f"[{label}] a folder for the shared space",
    )
def open_the_file(page: Page, label: str, note_id: str, path: str, room: bool = True) -> None:
    listed = (
        "() => {"
        "  const walk = (entry) => (entry ? [entry.path, ...(entry.children ?? []).flatMap(walk)] : []);"
        f"  return walk(window.ordenApp.workspace.tree).includes({json.dumps(path)})"
        "}"
    )
    show_space(page, path.split("/")[1])
    wait_for(page, listed, f"[{label}] {path} to arrive")
    page.evaluate("(path) => window.ordenApp.workspace.openEntry(path)", path)
    if not path.endswith(".canvas"):
        wait_for(page, "() => !!document.querySelector('.cm-content')", f"[{label}] the editor")
    if not room:
        return
    try:
        wait_for(
            page,
            f"() => window.ordenApp.rooms.carries({json.dumps(note_id)})",
            f"[{label}] {path} to join its room",
        )
    except SystemExit:
        page.screenshot(path=str(SHOTS / f"stuck-{label}.png"))
        seen = page.evaluate(
            "() => { const tab = window.ordenApp.workspace.active;"
            " return { path: tab?.path ?? null, kind: tab?.kind ?? null, shared: tab?.note?.shared ?? null,"
            " live: !!tab?.note?.live, remote: window.ordenApp.sync.tracked(tab?.path ?? '') ?? null } }"
        )
        say(f"[{label}] holds {json.dumps(seen)}")
        raise
def open_the_note(page: Page, label: str, note_id: str, space: str, room: bool = True) -> None:
    open_the_file(page, label, note_id, f"/{space}/{NOTE}", room)
def dismiss(page: Page) -> None:
    for _ in range(4):
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        layers = '.sheet, aside .spaces, [role="menu"], [role="dialog"][aria-label="Share"]'
        if not page.locator(layers).count():
            return
def space_row(page: Page, name: str = SPACE):
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    header = page.locator("aside .head button.name")
    header.wait_for(state="visible", timeout=10_000)
    page.wait_for_timeout(400)
    if not page.locator("aside .spaces").count():
        header.click()
    rows = page.locator("aside .spaces .line")
    rows.first.wait_for(state="visible", timeout=10_000)
    return rows.filter(has_text=name).first
def open_members(page: Page, name: str = SPACE):
    root = wait_for(
        page,
        "() => { const space = window.ordenApp.workspace.spaces.find("
        f"  (one) => one.name === {json.dumps(name)});"
        " return !!space && !!window.ordenApp.account.user"
        "  && !!window.ordenApp.sync.remoteIdFor(space.root) && space.root }",
        f"{name} to be the account's",
    )
    page.evaluate("(root) => window.ordenApp.settings.show('members', root)", root)
    pane = page.locator('[role="region"][aria-label="Settings"] .pane')
    pane.get_by_label("Add people by email").wait_for(state="visible", timeout=30_000)
    return pane
def close_members(page: Page) -> None:
    page.evaluate("() => window.ordenApp.settings.hide?.() ?? (window.ordenApp.settings.open = false)")
    page.wait_for_timeout(300)
def choose(page: Page, scope, label: str, option: str) -> None:
    scope.get_by_role("combobox", name=label).click()
    listed = page.get_by_role("listbox", name=label)
    listed.wait_for(state="visible", timeout=10_000)
    listed.get_by_role("option", name=option, exact=True).click()
    listed.wait_for(state="hidden", timeout=10_000)
def general_access(page: Page, scope, mode: str, role: str | None = None) -> None:
    access = scope.locator(".access")
    choose(page, access, "General access", mode)
    page.wait_for_timeout(500)
    if role:
        choose(page, access, "Role", role)
        page.wait_for_timeout(500)
def link_is(token: str, asked: str, role: str, mode: str) -> None:
    until = time.monotonic() + PATIENCE
    held = None
    while time.monotonic() < until:
        held = request(asked, token).get("link")
        if held and held.get("role") == role and held.get("mode") == mode:
            return
        time.sleep(0.3)
    raise SystemExit(f"the link is {held!r}, not {role} and {mode}")
def copied_link(page: Page, scope) -> str:
    button = scope.get_by_role("button", name="Copy link")
    try:
        button.click(timeout=15_000)
    except Exception as error:
        say(f"Copy link could not be pressed: {error}")
        scope.screenshot(path=str(SHOTS / "copy-link-held.png"))
        held = scope.evaluate(
            "(one) => [...one.querySelectorAll('button, input, [role=combobox]')]"
            ".map((el) => `${el.textContent?.trim() || el.getAttribute('aria-label')}:${el.disabled}`)"
        )
        raise SystemExit(f"Copy link stayed disabled; the controls are {held}")
    scope.get_by_role("button", name="Link copied").wait_for(timeout=10_000)
    url = page.evaluate("() => navigator.clipboard.readText()")
    found = re.search(r"/join/([a-f0-9]+)", url)
    if not found:
        raise SystemExit(f"Copy link copied {url!r}, which is not a join link")
    return found.group(1)
def invite(page: Page, scope, address: str) -> None:
    scope.get_by_label("Add people by email").fill(address)
    scope.get_by_role("button", name="Invite").click()
    scope.get_by_text(address).first.wait_for(timeout=10_000)
def rows_one_line(page: Page, scope, label: str, wrong, least: int) -> None:
    until = time.monotonic() + 10
    seen = scope.evaluate(ROWS_ONE_LINE)
    while (seen["wrong"] or seen["rows"] < least) and time.monotonic() < until:
        page.wait_for_timeout(100)
        seen = scope.evaluate(ROWS_ONE_LINE)
    if seen["rows"] < least:
        wrong(f"[{label}] shows {seen['rows']} people, not {least}")
    for one in seen["wrong"]:
        wrong(f"[{label}] a person's row is not one line of face, name and role: {one}")
def let_in(page: Page, label: str, keeps: bool = False) -> None:
    if keeps:
        keep = page.get_by_role("button", name="Keep them")
        try:
            keep.wait_for(timeout=10_000)
            keep.click()
        except Exception:
            say(f"[{label}] nothing was asked about the notes already here")
    wait_for(page, "() => window.ordenApp.account.signedIn", f"[{label}] the session")
def types_the_mailed_code(page: Page, worker, label: str, address: str, already: int) -> None:
    code = worker.waits_for_mail(
        address, r"(\d{6}) is your Orden code", f"[{label}] the sign-in code", already
    ).group(1)
    boxes = page.locator(".digits input").first
    boxes.wait_for(timeout=15_000)
    boxes.fill(code)
    say(f"[{label}] typed the code mailed to {address}")
def signs_in_by_link(page: Page, worker, label: str, address: str, wrong, shot: str | None = None) -> None:
    field = page.get_by_role("dialog").locator("input[type=email]")
    field.wait_for(state="visible", timeout=15_000)
    page.wait_for_timeout(300)
    if shot:
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            page.wait_for_timeout(400)
            page.screenshot(path=str(SHOTS / f"{shot}-{scheme}.png"))
        page.emulate_media(color_scheme="light")
    said = page.get_by_role("dialog").inner_text()
    if SPACE not in said or "Emil" in said:
        wrong(f"[{label}] the sign-in step says {said!r}")
    held = page.evaluate(
        "() => ({ signed: window.ordenApp.account.signedIn, spaces: window.ordenApp.account.spaces.length })"
    )
    if held != {"signed": False, "spaces": 0}:
        wrong(f"[{label}] the link let somebody in before they signed in: {held}")
    seen = page.evaluate("() => document.body.innerText")
    if "Together" in seen or "the first line" in seen:
        wrong(f"[{label}] the space is on screen before anybody signed in")
    already = len(worker.written())
    field.fill(address)
    page.get_by_role("button", name="Continue").click()
    types_the_mailed_code(page, worker, label, address, already)
    let_in(page, label, keeps=True)
    wait_for(
        page,
        f"() => window.ordenApp.account.user?.email === {json.dumps(address)}",
        f"[{label}] the account of {address}",
    )
def link_says_only_the_name(link: str, wrong) -> None:
    told = request(f"/v1/join/{link}")
    if {key: value for key, value in told.items() if value} != {"kind": "link", "space": SPACE, "signIn": True}:
        wrong(f"the link tells a stranger {told}")
    try:
        answer = request(f"/v1/join/{link}", None, {"device": "Windows"})
        wrong(f"the link let a stranger in: {answer}")
    except Exception as error:
        if getattr(error, "code", None) != 403:
            wrong(f"the link refused a stranger with {error!r}")
        else:
            say("the link tells a stranger the name of the space, and lets them no further")
def asked_nothing(page: Page, label: str, wrong) -> None:
    for what, selector in (
        ("an address field", "input[type=email]"),
        ("the code boxes", ".digits"),
    ):
        if page.locator(selector).count():
            wrong(f"[{label}] the link asked for {what}")
def settled(page: Page, label: str) -> None:
    wait_for(page, "() => !document.querySelector('.arriving')", f"[{label}] the first pass")
    page.wait_for_timeout(250)
def rename(page: Page, name: str) -> None:
    page.evaluate("(name) => window.ordenApp.account.rename(name)", name)
    wait_for(
        page,
        f"() => window.ordenApp.account.user?.name === {json.dumps(name)}",
        f"the person to be called {name}",
    )
def show_space(page: Page, name: str) -> None:
    page.evaluate(
        "(name) => {"
        "  const space = window.ordenApp.workspace.spaces.find((one) => one.name === name);"
        "  if (space) window.ordenApp.workspace.showSpace(space.id)"
        "}",
        name,
    )
def tree_row(page: Page, path: str):
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    row = page.locator(f'.row[data-path="{path}"]')
    row.wait_for(state="visible", timeout=10_000)
    return row
def open_the_note_share(page: Page, path: str):
    wait_for(
        page,
        f"() => !!window.ordenApp.sync.tracked({json.dumps(path)})",
        f"the account to hold {path}",
    )
    button = page.locator("[data-note-head] button.act").filter(has_text="Share").first
    button.wait_for(state="visible", timeout=10_000)
    button.click()
    popover = page.get_by_role("dialog", name="Share")
    popover.wait_for(state="visible", timeout=10_000)
    popover.get_by_label("Add people by email").wait_for(state="visible", timeout=30_000)
    return popover
def shared_with_you(page: Page, label: str, count: int = 1) -> None:
    wait_for(
        page,
        f"() => window.ordenApp.sharedWithYou.items.length === {count}",
        f"[{label}] a file shared on its own",
    )
def landed_alone(page: Page, label: str, note_id: str, wrong) -> None:
    wait_for(
        page,
        f"() => window.ordenApp.workspace.active?.note.shared === {json.dumps(note_id)}",
        f"[{label}] the shared file to open by itself",
    )
    wait_for(
        page,
        f"() => window.ordenApp.rooms.carries({json.dumps(note_id)})",
        f"[{label}] the file to join its room",
    )
    settled(page, label)
    chrome = page.evaluate(
        "() => [...document.querySelectorAll('[data-chrome], .strip')]"
        ".map((one) => one.dataset.chrome ?? one.className)"
    )
    if chrome:
        wrong(f"[{label}] a guest with one file still sees the app round it: {chrome}")
    if not page.locator(".pane").count():
        wrong(f"[{label}] the file itself is not on screen")
def guest_corner(page: Page, label: str, wrong):
    corner = page.locator(".guest-corner button.who")
    corner.wait_for(state="visible", timeout=10_000)
    name = page.evaluate("() => window.ordenApp.account.guest?.name ?? ''")
    if corner.inner_text().strip() != name.strip()[:1].upper():
        wrong(f"[{label}] the corner says {corner.inner_text()!r} for a guest called {name!r}")
    touch = page.evaluate("() => document.documentElement.hasAttribute('data-touch')")
    least = 48 if touch else 24
    box = corner.bounding_box() or {"width": 0, "height": 0}
    if box["width"] < least or box["height"] < least:
        wrong(f"[{label}] the corner is {box['width']}x{box['height']}, under {least}")
    if corner.evaluate("(one) => !!one.closest('[data-chrome]')"):
        wrong(f"[{label}] the corner is part of the app's chrome")
    return corner
def shared_row(page: Page, name: str):
    return space_row(page, name)
def typed(page: Page, at: int, said: str) -> None:
    page.click(".cm-content")
    page.evaluate(
        "(at) => {"
        "  window.orden.dispatch({ selection: { anchor: Math.min(at, window.orden.state.doc.length) } });"
        "  window.orden.focus()"
        "}",
        at,
    )
    page.keyboard.type(said, delay=12)
def agree(one: Page, two: Page, wanted: str) -> None:
    until = time.monotonic() + PATIENCE
    while time.monotonic() < until:
        if words(one) == words(two) and wanted in words(one):
            return
        one.wait_for_timeout(30)
    raise SystemExit(f"the two never agreed on {wanted!r}:\n{words(one)!r}\n{words(two)!r}")
def moved(page: Page, at: int) -> None:
    page.evaluate(
        "(at) => {"
        "  window.orden.dispatch({ selection: { anchor: at } });"
        "  window.orden.focus()"
        "}",
        at,
    )
def caret_names(page: Page) -> list[str]:
    return [
        name.strip()
        for name in page.locator(".cm-orden-caret-name").all_inner_texts()
        if name.strip()
    ]
def main() -> int:
    worker = Worker()
    failures: list[str] = []
    def wrong(what: str) -> None:
        say(f"FAILED: {what}")
        failures.append(what)
    with DRIVE.session(
        args=[
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            "--disable-renderer-backgrounding",
        ],
    ) as browser:
        worker.start()
        owner_token = worker.account(OWNER)
        space = request("/v1/spaces", owner_token, {"name": SPACE})["space"]
        note = request(
            f"/v1/spaces/{space['id']}/notes",
            owner_token,
            {"path": NOTE, "content": OPENING},
        )["note"]
        say(f"the owner holds {SPACE}/{NOTE} as {note['id']}")
        solo = request("/v1/spaces", owner_token, {"name": SOLO})["space"]
        one = request(
            f"/v1/spaces/{solo['id']}/notes",
            owner_token,
            {"path": ITEM, "content": ITEM_OPENING},
        )["note"]
        plane = request(
            f"/v1/spaces/{solo['id']}/notes",
            owner_token,
            {"path": ITEM_CANVAS, "content": ITEM_CANVAS_FILE},
        )["note"]
        say(f"and {SOLO}/{ITEM} as {one['id']}, with a canvas beside it")
        owner = fresh(browser, "owner", token=owner_token)
        wait_for(
            owner,
            f"() => window.ordenApp.workspace.spaces.some((one) => one.name === {json.dumps(SPACE)})",
            "[owner] the space to arrive",
        )
        pane = open_members(owner)
        invite(owner, pane, WRITER)
        pane.get_by_text("Invited").first.wait_for(timeout=10_000)
        owner.wait_for_timeout(200)
        rows_one_line(owner, pane, "members", wrong, 2)
        pane.screenshot(path=str(SHOTS / "members-invited.png"))
        say(f"Settings > Members lists {WRITER} as invited")
        token = worker.waits_for_mail(
            WRITER, r"https://(?:app\.)?orden\.so/join/([a-f0-9]+)", "the invitation"
        ).group(1)
        say("the invitation carries a link to the service")
        close_members(owner)
        already = len(worker.written())
        writer = fresh(browser, "writer", at=f"{ORIGIN}/join/{token}")
        if writer.evaluate("() => window.ordenApp.account.signedIn"):
            wrong("the invitation signed the writer in before the code was typed")
        types_the_mailed_code(writer, worker, "writer", WRITER, already)
        let_in(writer, "writer", keeps=True)
        theirs = joined(writer, "writer", space["id"], "write")
        settled(writer, "writer")
        writer.screenshot(path=str(SHOTS / "invited-straight-in.png"))
        say(f"{WRITER} is in {SPACE} once the mailed code is typed")
        held = writer.evaluate("() => window.ordenApp.account.user?.email ?? null")
        if held != WRITER:
            wrong(f"the link opened {held!r} rather than {WRITER}")
        shared = writer.evaluate(
            "(id) => window.ordenApp.account.spaces.find((one) => one.id === id)?.shared",
            space["id"],
        )
        if shared is not True:
            wrong(f"the writer's copy of the space says shared={shared!r}")
        spent = fresh(browser, "spent", at=f"{ORIGIN}/join/{token}")
        spent.get_by_text("That link does not open anything").wait_for(timeout=15_000)
        spent.wait_for_timeout(250)
        spent.screenshot(path=str(SHOTS / "used-link.png"))
        if spent.evaluate("() => window.ordenApp.account.signedIn"):
            wrong("a used invitation opened a second session")
        say("the same link twice says so once, with the code behind it")
        spent.close()
        open_the_note(owner, "owner", note["id"], SPACE)
        open_the_note(writer, "writer", note["id"], theirs)
        typed(owner, len(OPENING), "from the owner\n")
        typed(writer, 0, "from the writer\n")
        agree(owner, writer, "from the owner")
        if "from the writer" not in words(owner):
            wrong("what the invited person wrote never reached the owner")
        say("both of them hold the same words")
        moved(writer, 3)
        owner.wait_for_selector(".cm-orden-caret", timeout=10_000)
        owner.wait_for_timeout(150)
        names = caret_names(owner)
        owner.locator(".cm-editor").first.screenshot(path=str(SHOTS / "named-caret.png"))
        if names != ["writer"]:
            wrong(f"the caret is labelled {names!r} rather than the person")
        else:
            say("the caret carries the person's name rather than the device's")
        space_row(owner)
        owner.wait_for_timeout(200)
        owner.locator("aside .spaces").screenshot(
            path=str(SHOTS / "shared-in-the-switcher.png")
        )
        if not owner.locator("aside .spaces .shared").count():
            wrong("the switcher does not mark the space as shared")
        dismiss(owner)
        pane = open_members(owner)
        link = copied_link(owner, pane)
        say(f"Copy link gave /join/{link}, made on first need")
        general_access(owner, pane, "Anyone with the link", "Can edit")
        link_is(owner_token, f"/v1/spaces/{space['id']}/share", "write", "open")
        pane.screenshot(path=str(SHOTS / "members-anyone.png"))
        if copied_link(owner, pane) != link:
            wrong("choosing who the link lets in made a new link")
        close_members(owner)
        say("general access is Anyone with the link, who can edit")
        link_says_only_the_name(link, wrong)
        pocketed = fresh(browser, "pocketed", at=f"{ORIGIN}/join/{link}", device=THUMB)
        pocketed.get_by_role("dialog").locator("input[type=email]").wait_for(state="visible", timeout=15_000)
        pocketed.wait_for_timeout(400)
        pocketed.screenshot(path=str(SHOTS / "link-sign-in-phone.png"))
        pocketed.context.close()
        guest = fresh(browser, "guest", at=f"{ORIGIN}/join/{link}")
        signs_in_by_link(guest, worker, "guest", BY_LINK, wrong, "link-sign-in")
        mine = joined(guest, "guest", space["id"], "write")
        settled(guest, "guest")
        guest.screenshot(path=str(SHOTS / "link-signed-in.png"))
        say(f"the link put {BY_LINK} in {SPACE}, to write, once signed in")
        if guest.evaluate("() => window.ordenApp.account.guest"):
            wrong("the link made a guest rather than a member")
        named = BY_LINK.split("@")[0]
        open_the_note(guest, "guest", note["id"], mine, room=False)
        typed(guest, 0, "from a guest\n")
        agree(owner, guest, "from a guest")
        say("what the guest wrote is in the same note as the owner's words")
        moved(guest, 5)
        owner.wait_for_timeout(250)
        if named not in caret_names(owner):
            wrong(f"the owner sees {caret_names(owner)!r} rather than {named!r}")
        owner.locator(".cm-editor").first.screenshot(path=str(SHOTS / "guest-caret.png"))
        rename(guest, "Ada")
        moved(guest, 7)
        until = time.monotonic() + PATIENCE
        while time.monotonic() < until and "Ada" not in caret_names(owner):
            moved(guest, 7 if int(time.monotonic() * 2) % 2 else 9)
            owner.wait_for_timeout(200)
        if "Ada" not in caret_names(owner):
            wrong(f"the rename never reached the owner: {caret_names(owner)!r}")
        else:
            say("the name they chose is the name over their caret")
        owner.locator(".cm-editor").first.screenshot(path=str(SHOTS / "renamed-caret.png"))
        pane = open_members(owner)
        choose(owner, pane.locator(".access"), "Role", "Can view")
        link_is(owner_token, f"/v1/spaces/{space['id']}/share", "read", "open")
        close_members(owner)
        reader = fresh(browser, "reader", at=f"{ORIGIN}/join/{link}")
        signs_in_by_link(reader, worker, "reader", BY_LINK_TOO, wrong)
        here = joined(reader, "reader", space["id"], "read")
        settled(reader, "reader")
        say("the same link put a second person in the space, to read")
        open_the_note(reader, "reader", note["id"], here, room=False)
        wait_for(reader, "() => document.querySelector('.cm-content')?.textContent.includes('from a guest')", "[reader] the words")
        before = words(reader)
        for wanted in ("from the owner", "from the writer", "from a guest"):
            if wanted not in before:
                wrong(f"the reader cannot see {wanted!r}:\n{before!r}")
        editable = reader.locator(".cm-content").get_attribute("contenteditable")
        if editable != "false":
            wrong(f"the reader's editor says contenteditable={editable!r}")
        reader.click(".cm-content")
        reader.keyboard.type("this should go nowhere", delay=8)
        reader.wait_for_timeout(400)
        if words(reader) != before:
            wrong("the reader typed into a note they may only read")
        reader.locator(".cm-editor").first.screenshot(path=str(SHOTS / "guest-read-only.png"))
        owner.wait_for_timeout(600)
        if "this should go nowhere" in words(owner):
            wrong("what a reader typed crossed to the owner")
        stored = request(f"/v1/notes/{note['id']}", owner_token)["content"]
        if "this should go nowhere" in stored:
            wrong("what a reader typed reached the account")
        space_row(reader, here).locator(".more").click()
        reader.wait_for_selector('.menu[role="menu"]', timeout=10_000)
        offered = reader.locator('.menu [role="menuitem"]').all_inner_texts()
        dismiss(reader)
        if any(word in " ".join(offered) for word in ("New note", "Rename")):
            wrong(f"a reader is offered {offered!r}")
        else:
            say(f"a reader's menu offers only {offered!r}")
        pane = open_members(owner)
        general_access(owner, pane, "Only people invited")
        link_is(owner_token, f"/v1/spaces/{space['id']}/share", "read", "approval")
        close_members(owner)
        say("the owner set general access to only people invited")
        waiting = fresh(browser, "waiting", at=f"{ORIGIN}/join/{link}")
        signs_in_by_link(waiting, worker, "waiting", ASKING, wrong)
        waiting.get_by_text("Waiting for Emil").wait_for(timeout=15_000)
        waiting.wait_for_timeout(250)
        waiting.screenshot(path=str(SHOTS / "guest-waiting.png"))
        say("the visitor signed in and is waiting on a page that says so")
        if waiting.evaluate(
            "(id) => window.ordenApp.account.spaces.some((one) => one.id === id)",
            space["id"],
        ):
            wrong("somebody waiting to be let in already holds the space")
        pane = open_members(owner)
        asking = pane.locator(".row.person.asking").filter(has_text=ASKING)
        asking.wait_for(timeout=15_000)
        owner.wait_for_timeout(200)
        pane.screenshot(path=str(SHOTS / "owner-asked.png"))
        asking.get_by_role("button", name="Accept").click()
        owner.wait_for_timeout(300)
        close_members(owner)
        say("the owner pressed Accept in Settings > Members")
        joined(waiting, "waiting", space["id"], "read")
        waiting.wait_for_timeout(400)
        waiting.screenshot(path=str(SHOTS / "guest-let-in.png"))
        if waiting.get_by_role("dialog").count():
            wrong("the waiting page is still up after the owner accepted")
        say("the calm page turned into the space, with nothing pressed")
        open_the_file(owner, "owner", one["id"], f"/{SOLO}/{ITEM}")
        popover = open_the_note_share(owner, f"/{SOLO}/{ITEM}")
        owner.wait_for_timeout(200)
        popover.screenshot(path=str(SHOTS / "share-a-note.png"))
        if popover.get_by_role("tab", name="Share").get_attribute("aria-selected") != "true":
            wrong("the Share button did not open on the Share tab")
        invite(owner, popover, ALONE)
        owner.wait_for_timeout(200)
        rows_one_line(owner, popover, "share invited", wrong, 2)
        popover.screenshot(path=str(SHOTS / "share-a-note-invited.png"))
        dismiss(owner)
        if popover.count() and popover.is_visible():
            wrong("Escape did not close the Share popover")
        say(f"{ALONE} was given one note out of {SOLO}")
        token = worker.waits_for_mail(
            ALONE, r"https://(?:app\.)?orden\.so/join/([a-f0-9]+)", "the note's invitation"
        ).group(1)
        said = worker.mail_to(ALONE)
        if "shared the note" not in said:
            wrong("the mail does not say a note was shared")
        if "shared the space" in said:
            wrong("the mail about one note says a space was shared")
        already = len(worker.written())
        alone = fresh(browser, "alone", at=f"{ORIGIN}/join/{token}")
        types_the_mailed_code(alone, worker, "alone", ALONE, already)
        let_in(alone, "alone", keeps=True)
        shared_with_you(alone, "alone")
        settled(alone, "alone")
        say(f"{ALONE} is in, holding one file")
        held = alone.evaluate(
            "(id) => window.ordenApp.account.spaces.some((one) => one.id === id)",
            solo["id"],
        )
        if held:
            wrong("one shared note brought the space it came out of with it")
        folder = alone.evaluate(
            "(id) => window.ordenApp.workspace.spaces.some("
            "  (one) => window.ordenApp.sync.remoteIdFor(one.root) === id)",
            solo["id"],
        )
        if folder:
            wrong("one shared note made a folder for somebody else's space")
        wait_for(
            alone,
            f"() => window.ordenApp.workspace.active?.note.shared === {json.dumps(one['id'])}",
            "[alone] the shared note to open by itself",
        )
        wait_for(
            alone,
            f"() => window.ordenApp.rooms.carries({json.dumps(one['id'])})",
            "[alone] the shared note to join its room",
        )
        alone.wait_for_timeout(250)
        alone.screenshot(path=str(SHOTS / "shared-note-open.png"))
        desk = fresh(browser, "desk", token=alone.evaluate("() => localStorage.getItem('orden:session')"))
        shared_with_you(desk, "desk")
        settled(desk, "desk")
        row = shared_row(desk, ITEM[:-3])
        desk.wait_for_timeout(250)
        desk.locator("aside .spaces").screenshot(path=str(SHOTS / "shared-with-you.png"))
        if not desk.locator("aside .spaces .from").count():
            wrong("the shared file is not grouped under whoever shared it")
        if not row.locator(".shared").count():
            wrong("the shared file's row does not wear the shared mark")
        row.locator(".orden-row").first.click()
        wait_for(
            desk,
            "() => !!window.ordenApp.workspace.active?.note.shared",
            "[desk] the shared note to open in a tab",
        )
        desk.wait_for_timeout(250)
        if not desk.locator(".tab .shared").count():
            wrong("the tab on a shared file does not wear the shared mark")
        desk.context.close()
        say("the link opened the note by itself, in its room; the app lists it under its owner with the mark")
        open_the_file(owner, "owner", one["id"], f"/{SOLO}/{ITEM}")
        typed(owner, len(ITEM_OPENING), "from the owner\n")
        typed(alone, 0, "from the one person\n")
        agree(owner, alone, "from the owner")
        if "from the one person" not in words(owner):
            wrong("what the one person wrote never reached the owner")
        say("both of them hold the same words, with no space between them")
        reachable = alone.evaluate(
            "async (id) => {"
            "  const answer = await fetch(`/v1/notes/${id}`,"
            "    { headers: { authorization: `Bearer ${window.ordenApp.account.token}` } });"
            "  return answer.status"
            "}",
            plane["id"],
        )
        if reachable != 404:
            wrong(f"the canvas beside the shared note answered {reachable}")
        else:
            say("the file beside it is a file that does not exist")
        held = alone.evaluate("() => localStorage.getItem('orden:session')")
        phone = fresh(browser, "phone", token=held, viewport=PHONE)
        shared_with_you(phone, "phone")
        settled(phone, "phone")
        shared_row(phone, ITEM[:-3])
        phone.wait_for_timeout(300)
        phone.screenshot(path=str(SHOTS / "shared-with-you-phone.png"))
        shared_row(phone, ITEM[:-3]).locator(".orden-row").click()
        wait_for(
            phone,
            "() => !!window.ordenApp.workspace.active?.note.shared",
            "[phone] the shared note to open",
        )
        phone.wait_for_timeout(400)
        phone.screenshot(path=str(SHOTS / "shared-note-phone.png"))
        say("the same row and the same tab under a thumb")
        open_the_file(owner, "owner", plane["id"], f"/{SOLO}/{ITEM_CANVAS}", room=False)
        popover = open_the_note_share(owner, f"/{SOLO}/{ITEM_CANVAS}")
        general_access(owner, popover, "Anyone with the link", "Can edit")
        link_is(owner_token, f"/v1/spaces/{solo['id']}/share?item={plane['id']}", "write", "open")
        canvas_link = copied_link(owner, popover)
        dismiss(owner)
        say("the canvas's own Share popover lets anyone with its link draw")
        drawer = fresh(browser, "drawer", at=f"{ORIGIN}/join/{canvas_link}")
        let_in(drawer, "drawer")
        asked_nothing(drawer, "drawer", wrong)
        shared_with_you(drawer, "drawer")
        if drawer.evaluate("() => window.ordenApp.account.user"):
            wrong("a link to one canvas made an account rather than a guest")
        landed_alone(drawer, "drawer", plane["id"], wrong)
        drawer.screenshot(path=str(SHOTS / "shared-canvas.png"))
        say("a guest with no account is drawing on one shared canvas, and sees nothing else")
        if drawer.evaluate("() => window.ordenApp.account.spaces.length"):
            wrong("a link to one canvas handed over a space as well")
        drawer.reload(wait_until="domcontentloaded")
        wait_for(drawer, "() => !!window.ordenApp", "[drawer] the app to start again")
        landed_alone(drawer, "drawer", plane["id"], wrong)
        say("the guest who came back is back in the canvas, alone")
        thumb = fresh(browser, "thumb", at=f"{ORIGIN}/join/{canvas_link}", viewport=PHONE)
        let_in(thumb, "thumb")
        landed_alone(thumb, "thumb", plane["id"], wrong)
        guest_corner(thumb, "thumb", wrong)
        thumb.screenshot(path=str(SHOTS / "shared-canvas-phone.png"))
        say("and on a phone, with the guest's corner")
        if not owner.locator('[data-chrome="top"]').count():
            wrong("the owner lost the app's bar")
        open_the_file(owner, "owner", one["id"], f"/{SOLO}/{ITEM}")
        popover = open_the_note_share(owner, f"/{SOLO}/{ITEM}")
        general_access(owner, popover, "Anyone with the link", "Can edit")
        link_is(owner_token, f"/v1/spaces/{solo['id']}/share?item={one['id']}", "write", "open")
        note_link = copied_link(owner, popover)
        popover.screenshot(path=str(SHOTS / "share-a-note-anyone.png"))
        dismiss(owner)
        named = fresh(browser, "named", at=f"{ORIGIN}/join/{note_link}")
        let_in(named, "named")
        landed_alone(named, "named", one["id"], wrong)
        corner = guest_corner(named, "named", wrong)
        named.screenshot(path=str(SHOTS / "guest-corner.png"))
        pop = named.get_by_role("dialog", name="Account")
        corner.click()
        pop.wait_for(state="visible", timeout=10_000)
        named.wait_for_timeout(250)
        named.screenshot(path=str(SHOTS / "guest-corner-open.png"))
        named.keyboard.press("Escape")
        pop.wait_for(state="hidden", timeout=10_000)
        corner.click()
        pop.wait_for(state="visible", timeout=10_000)
        named.locator(".cm-content").click()
        pop.wait_for(state="hidden", timeout=10_000)
        say("the corner opens on a press, and Escape or a press past it shuts it")
        corner.click()
        field = pop.locator("input")
        field.fill("Grace")
        field.press("Enter")
        wait_for(
            named,
            "() => window.ordenApp.account.guest?.name === 'Grace'",
            "[named] the guest to be called Grace",
        )
        if corner.inner_text().strip() != "G":
            wrong(f"the corner says {corner.inner_text()!r} after the guest became Grace")
        named.keyboard.press("Escape")
        open_the_file(owner, "owner", one["id"], f"/{SOLO}/{ITEM}")
        until = time.monotonic() + PATIENCE
        seen: list[str] = []
        while time.monotonic() < until and "Grace" not in seen:
            moved(named, 3 if int(time.monotonic() * 2) % 2 else 6)
            owner.wait_for_timeout(250)
            seen = caret_names(owner)
        if "Grace" not in seen:
            wrong(f"the owner reads {seen!r} over the guest's caret, not Grace")
        else:
            say("the name the guest chose in the corner is the name over their caret")
        popover = open_the_note_share(owner, f"/{SOLO}/{ITEM}")
        invite(owner, popover, LATER)
        for scheme in ("light", "dark"):
            owner.emulate_media(color_scheme=scheme)
            rows_one_line(owner, popover, f"share people {scheme}", wrong, 4)
            owner.wait_for_timeout(250)
            popover.screenshot(path=str(SHOTS / f"share-people-{scheme}.png"))
        owner.emulate_media(color_scheme="light")
        dismiss(owner)
        say("the Share popover draws the owner, a member, a guest and an invite each on one line, light and dark")
        pocket = fresh(browser, "pocket", at=f"{ORIGIN}/join/{note_link}", device=THUMB)
        let_in(pocket, "pocket")
        landed_alone(pocket, "pocket", one["id"], wrong)
        if not pocket.evaluate("() => document.documentElement.dataset.device === 'phone'"):
            wrong("[pocket] the app did not take the handheld for a phone")
        box = guest_corner(pocket, "pocket", wrong).bounding_box()
        words_at = pocket.evaluate(
            "() => { const range = document.createRange();"
            " range.selectNodeContents(document.querySelector('.cm-content'));"
            " return [...range.getClientRects()].filter((one) => one.width && one.height)"
            ".map((one) => [one.left, one.top, one.right, one.bottom]) }"
        )
        if box:
            under = [
                one
                for one in words_at
                if one[0] < box["x"] + box["width"]
                and one[2] > box["x"]
                and one[1] < box["y"] + box["height"]
                and one[3] > box["y"]
            ]
            if under:
                wrong(f"[pocket] the corner covers the note's words at {under}")
        pocket.screenshot(path=str(SHOTS / "guest-corner-phone.png"))
        pocket.locator(".guest-corner button.who").tap()
        held = pocket.get_by_role("dialog", name="Account")
        held.wait_for(state="visible", timeout=10_000)
        shown = held.bounding_box() or {"x": -1, "width": 0}
        if shown["x"] < 0 or shown["x"] + shown["width"] > PHONE["width"]:
            wrong(f"[pocket] the corner's layer runs off the screen: {shown}")
        pocket.wait_for_timeout(250)
        pocket.screenshot(path=str(SHOTS / "guest-corner-phone-open.png"))
        pocket.locator(".cm-content").tap(position={"x": 40, "y": 300})
        held.wait_for(state="hidden", timeout=10_000)
        pocket.context.close()
        say("on a phone the corner is a thumb's size, clear of the words, and taps open and shut")
        corner.click()
        pop.get_by_role("button", name="Sign in").click()
        named.locator("input[type=email]").wait_for(state="visible", timeout=10_000)
        named.wait_for_timeout(250)
        named.screenshot(path=str(SHOTS / "guest-corner-sign-in.png"))
        say("Sign in in the corner opens the app's sign-in")
        grace = "grace@example.com"
        named.locator("input[type=email]").fill(grace)
        already = len(worker.written())
        named.get_by_role("button", name="Continue").click()
        code = worker.waits_for_mail(
            grace, r"(\d{6}) is your Orden code", "[named] the sign-in code", already
        ).group(1)
        named.locator(".digits input").first.fill(code)
        let_in(named, "named", keeps=True)
        wait_for(named, "() => !!window.ordenApp.account.user", "[named] the account")
        wait_for(
            named,
            f"() => window.ordenApp.workspace.active?.note.shared === {json.dumps(one['id'])}",
            "[named] the shared note to still be open once signed in",
        )
        settled(named, "named")
        if named.locator(".guest-corner button.who").count():
            wrong("the guest's corner stayed after signing in")
        named.screenshot(path=str(SHOTS / "guest-corner-signed-in.png"))
        say("signed in from the corner, and still in the file, with the app round it")
        request(
            f"/v1/spaces/{solo['id']}/share/members/{ALONE}?item={one['id']}",
            owner_token,
            method="DELETE",
        )
        wait_for(
            alone,
            "() => window.ordenApp.sharedWithYou.items.length === 0",
            "[alone] the row to go once it was taken back",
        )
        wait_for(
            alone,
            "() => !window.ordenApp.workspace.tabs.some((tab) => tab.note.shared)",
            "[alone] the tab on it to close",
        )
        alone.wait_for_timeout(300)
        alone.screenshot(path=str(SHOTS / "shared-note-revoked.png"))
        say("the row went and the tab closed, with nothing asked")
        say("everybody who was let in was let in")
    if failures:
        print("\nFAILED", flush=True)
        for one in failures:
            print(f"  - {one}", flush=True)
        return 1
    print(
        "\nevery way in opened by itself: a mailed link, two who signed in, one that asked"
        " first, one note and one canvas",
        flush=True,
    )
    return 0
sys.exit(main())
