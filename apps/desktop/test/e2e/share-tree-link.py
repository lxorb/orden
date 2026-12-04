import json
import re
import sys
import time
from playwright.sync_api import Browser, Page
import harness
from harness import CHATS_ON, Drive

DRIVE = Drive(__file__, served=False)
say = DRIVE.say
SHOTS = DRIVE.shots
ORIGIN = harness.worker_origin()
PATIENCE = 40
SYNCED = 60
OWNER = "owner-tree@example.com"
READER = "reader-tree@example.com"
SPACE = "Travel"
FILES = {
    "Trip/Trip.md": "# Trip\n\nWhere we go and when.\n",
    "Trip/Day one.md": "# Day one\n\nThe train at nine.\n",
    "Trip/Day two.md": "# Day two\n\nUp the hill.\n",
    "Trip/Map/Map.md": "",
    "Trip/Map/North.md": "# North\n\nThe hill.\n",
    "Lone.md": "# Lone\n\nA note on its own.\n",
    "Empty/Empty.md": "",
    "Empty/Inside.md": "# Inside\n\nWords inside.\n",
}
ICONS = {
    "Trip/Day two.md": {"icon": "\U0001F680", "icon-color": "red"},
    "Lone.md": {"icon": "\U0001F33F"},
}
WORDS = """() => [...document.querySelectorAll('.cm-content .cm-line')].map((one) => one.textContent.trim()).filter(Boolean)"""
ROWS = "[data-shared-sidebar] [role=tree] .row"
OWN_ROWS = "[data-sidebar] [role=tree] .row"
LOOKS = """(rows) => rows.map((row) => {
  const label = row.querySelector('.orden-row-label').getBoundingClientRect()
  const twist = row.querySelector('.twist')
  return {
    name: row.querySelector('.orden-row-label').textContent.trim(),
    level: row.style.getPropertyValue('--level'),
    indent: getComputedStyle(row).paddingInlineStart,
    twist: twist ? (twist.getBoundingClientRect().left > label.left ? 'right' : 'left') : 'none',
    icon: row.querySelector('.mark')?.innerHTML ?? '',
    height: Math.round(row.getBoundingClientRect().height),
  }
})"""
BACK = "Back to my space"
FIRST_LOOK = """(() => {
  window.sideSeen = []
  new MutationObserver(() => {
    const side = document.querySelector('[data-shared-sidebar]')
    if (side) window.sideSeen.push(side.classList.contains('open'))
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
})()"""
PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"
wrong: list[str] = []
def failed(words: str) -> None:
    wrong.append(words)
    print(f"  WRONG: {words}", flush=True)
def wait_for(page: Page, script: str, what: str, arg: object = None, patience: float = PATIENCE):
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script, arg)
        if answer:
            return answer
        page.wait_for_timeout(100)
    raise SystemExit(f"gave up waiting for {what}")
def device(browser: Browser, label: str, at: str, token: str | None = None, wide: bool = True) -> Page:
    size = {"width": 1180, "height": 760} if wide else {"width": 390, "height": 780}
    phone = {} if wide else {"has_touch": True, "is_mobile": True, "user_agent": PHONE}
    context = browser.new_context(viewport=size, **phone)
    context.add_init_script(CHATS_ON)
    context.add_init_script(FIRST_LOOK)
    if token:
        context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.on("pageerror", lambda error: failed(f"[{label}] page error: {error}"))
    page.goto(at, wait_until="domcontentloaded")
    wait_for(page, "() => !!window.ordenApp", f"[{label}] the app")
    return page
def link_to(worker: harness.Worker, token: str, space: str, note: str, role: str = "read") -> str:
    worker.request(
        f"/v1/spaces/{space}/share/link?item={note}",
        token=token,
        body={"role": role, "mode": "open"},
        method="PUT",
    )
    link = worker.request(f"/v1/spaces/{space}/share?item={note}", token=token)
    found = re.search(r"/join/([a-f0-9]+)", link["link"]["url"])
    if not found:
        raise SystemExit(f"that is not a join link: {link}")
    return f"/join/{found.group(1)}"
def showing(page: Page, label: str, note: str) -> None:
    wait_for(
        page,
        "(id) => window.ordenApp.workspace.active?.note.shared === id",
        f"[{label}] {note} in front",
        note,
    )
def address(page: Page, label: str, path: str) -> None:
    try:
        wait_for(page, "(path) => location.pathname === path", f"[{label}] the address {path}", path, 10)
        say(f"[{label}] the address bar says {path}")
    except SystemExit:
        failed(f"[{label}] the address bar says {page.evaluate('() => location.pathname')}, not {path}")
def sidebar(page: Page, label: str, names: list[str], buttons: tuple[str, ...] = ("Hide left sidebar",)) -> None:
    try:
        wait_for(page, f"(n) => document.querySelectorAll({json.dumps(ROWS)}).length === n", f"[{label}] the rows", len(names))
    except SystemExit:
        failed(f"[{label}] the sidebar does not list {names}")
        return
    listed = page.evaluate(
        f"() => [...document.querySelectorAll({json.dumps(ROWS)})].map((one) => one.querySelector('.orden-row-label').textContent.trim())"
    )
    if listed != names:
        failed(f"[{label}] the sidebar lists {listed}, not {names}")
    chrome = page.evaluate(
        "() => [...document.querySelectorAll('[data-chrome], [data-sidebar], [role=tablist], .strip')]"
        ".map((one) => one.dataset.chrome ?? one.className)"
    )
    if chrome:
        failed(f"[{label}] the normal app is still round the shared notes: {chrome}")
    others = page.evaluate(
        "() => [...document.querySelectorAll('[data-shared-sidebar] button')]"
        ".filter((one) => !one.matches('[role=tree] .row'))"
        ".map((one) => one.getAttribute('aria-label') ?? one.textContent.trim())"
    )
    if others != list(buttons):
        failed(f"[{label}] the sidebar has buttons beside its notes: {others}")
    say(f"[{label}] the sidebar lists {listed} and nothing else")
def first_look(page: Page, label: str, wide: bool) -> None:
    seen = page.evaluate("() => window.sideSeen")
    if not seen:
        failed(f"[{label}] no sidebar was ever drawn")
    elif wide and not all(seen):
        failed(f"[{label}] the sidebar was drawn folded before it opened: {seen}")
    elif not wide and any(seen):
        failed(f"[{label}] the sidebar was drawn open over the note: {seen}")
    else:
        say(f"[{label}] the sidebar was drawn {'open' if wide else 'shut'} from the first frame")
def same_rows(owner: Page, root: str, other: Page, label: str) -> None:
    trip = f"{root.rstrip('/')}/Trip"
    owner.evaluate("(path) => { if (!window.ordenApp.workspace.isExpanded(path)) window.ordenApp.workspace.toggleFolder(path) }", trip)
    selector = f'{OWN_ROWS}[data-path^="{trip}"]'
    owner.evaluate("(path) => window.ordenApp.workspace.openRow(path)", f"{trip}/Trip.md")
    show = owner.get_by_role("button", name="Show left sidebar")
    if show.count():
        show.first.click()
    owner.wait_for_timeout(600)
    try:
        wait_for(owner, f"() => document.querySelectorAll({json.dumps(selector)}).length === 4", "[owner] Trip open in the sidebar")
    except SystemExit as gave_up:
        failed(str(gave_up))
        return
    mine = owner.locator(selector).evaluate_all(LOOKS)
    theirs = other.locator(ROWS).evaluate_all(LOOKS)
    if mine != theirs:
        failed(f"[{label}] the shared tree is not drawn as the owner's: {json.dumps(theirs)} against {json.dumps(mine)}")
        return
    say(f"[{label}] every row matches the owner's sidebar: {json.dumps([[one['name'], one['level'], one['twist'], one['indent']] for one in mine])}")
    for scheme in ("dark", "light"):
        for page in (owner, other):
            page.emulate_media(color_scheme=scheme)
        owner.wait_for_timeout(500)
        DRIVE.shot(owner, f"owner-{scheme}")
        DRIVE.shot(other, f"{label}-{scheme}")
def own_words_only(page: Page, label: str, says: str) -> None:
    wait_for(
        page,
        "(says) => [...document.querySelectorAll('.cm-content .cm-line')].some((one) => one.textContent.trim() === says)",
        f"[{label}] the words of the note",
        says,
    )
    words = page.evaluate(WORDS)
    front = page.locator(".cm-line.orden-frontmatter").count()
    if front or [one for one in words if one == "---" or one.startswith("icon")]:
        failed(f"[{label}] the note's chosen icon is among its words: {words}")
    else:
        say(f"[{label}] the note reads {words}, with no word of its chosen icon")
def choose(page: Page, name: str) -> None:
    page.locator(ROWS, has_text=name).first.click()
def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account(OWNER)
        worker.sql(f"update users set sync_version = 2 where email = '{OWNER}'")
        worker.request("/v1/me", token, {"name": "Emil"}, method="PATCH")
        space = worker.request("/v1/spaces", token=token, body={"name": SPACE})["space"]
        owner = device(browser, "owner", ORIGIN, token)
        root = wait_for(
            owner,
            "(id) => { const space = window.ordenApp.workspace.spaces.find("
            "  (one) => window.ordenApp.sync.remoteIdFor(one.root) === id);"
            " if (!space) return null; window.ordenApp.workspace.showSpace(space.id); return space.root }",
            "[owner] the space",
            space["id"],
            patience=SYNCED,
        )
        ids: dict[str, str] = {}
        for name, text in FILES.items():
            path = f"{root.rstrip('/')}/{name}"
            owner.evaluate(
                "async ([path, text]) => { await window.ordenApp.tasks().then((t) => t.writeFile(path, text)) }",
                [path, text],
            )
            ids[name] = wait_for(
                owner,
                "(path) => window.ordenApp.sync.tracked(path)?.id ?? null",
                f"[owner] {name} on the account",
                path,
                patience=SYNCED,
            )
        say(f"the owner holds {json.dumps(ids)}")
        for name, icon in ICONS.items():
            owner.evaluate(
                "([path, icon]) => window.ordenApp.workspace.itemMeta.set(path, icon)",
                [f"{root.rstrip('/')}/{name}", icon],
            )
            until = time.monotonic() + SYNCED
            while icon["icon"] not in (held := worker.query(f"select meta from notes where id = '{ids[name]}'")[0]["meta"] or ""):
                if time.monotonic() > until:
                    raise SystemExit(f"gave up waiting for the icon of {name} on the account, which holds {held!r}")
                owner.wait_for_timeout(500)
        trip, day_two = ids["Trip/Trip.md"], ids["Trip/Day two.md"]
        link = link_to(worker, token, space["id"], trip)
        names = ["Trip", "Map", "Day one", "Day two"]

        guest = device(browser, "guest", ORIGIN + link)
        showing(guest, "guest", trip)
        address(guest, "guest", link)
        sidebar(guest, "guest", names)
        first_look(guest, "guest", True)
        same_rows(owner, root, guest, "guest")
        DRIVE.shot(guest, "guest-folder")
        choose(guest, "Day two")
        showing(guest, "guest", day_two)
        address(guest, "guest", f"{link}/{day_two}")
        own_words_only(guest, "guest", "Up the hill.")
        DRIVE.shot(guest, "guest-subnote")
        guest.reload(wait_until="domcontentloaded")
        wait_for(guest, "() => !!window.ordenApp", "[guest] the app again")
        showing(guest, "guest", day_two)
        address(guest, "guest", f"{link}/{day_two}")
        sidebar(guest, "guest", names)
        say("[guest] a reload is back on Day two")
        choose(guest, "Trip")
        showing(guest, "guest", trip)
        address(guest, "guest", link)
        guest.locator("[data-shared-sidebar] [data-side-toggle]").click()
        try:
            wait_for(guest, "() => document.querySelector('[data-shared-sidebar] aside')?.inert === true", "[guest] the folded sidebar")
            guest.wait_for_timeout(600)
            DRIVE.shot(guest, "guest-folded")
            guest.reload(wait_until="domcontentloaded")
            showing(guest, "guest", trip)
            wait_for(guest, "() => !!document.querySelector('[data-shared-sidebar]')", "[guest] the sidebar after a reload")
            guest.wait_for_timeout(600)
            if guest.evaluate("() => window.sideSeen.some(Boolean)"):
                failed("[guest] the folded sidebar came back open after a reload")
            else:
                say("[guest] the sidebar folded for this link stays folded over a reload")
            guest.locator("[data-shared-sidebar] [data-side-toggle]").click()
            wait_for(guest, "() => document.querySelector('[data-shared-sidebar] aside')?.inert === false", "[guest] the sidebar back")
        except SystemExit as gave_up:
            failed(str(gave_up))

        phone = device(browser, "phone", f"{ORIGIN}{link}/{day_two}", wide=False)
        showing(phone, "phone", day_two)
        address(phone, "phone", f"{link}/{day_two}")
        own_words_only(phone, "phone", "Up the hill.")
        DRIVE.shot(phone, "phone-subnote")
        if not phone.evaluate("() => document.querySelector('[data-shared-sidebar] aside')?.inert === true"):
            failed("[phone] the sidebar is open over the note it was asked to show")
        first_look(phone, "phone", False)
        phone.locator("[data-shared-sidebar] [data-side-toggle]").click()
        try:
            wait_for(phone, "() => document.querySelector('[data-shared-sidebar] aside')?.inert === false", "[phone] the sidebar")
            phone.wait_for_timeout(400)
            DRIVE.shot(phone, "phone-sidebar")
            choose(phone, "Day one")
            showing(phone, "phone", ids["Trip/Day one.md"])
            wait_for(phone, "() => document.querySelector('[data-shared-sidebar] aside')?.inert === true", "[phone] the sidebar out of the way")
            address(phone, "phone", f"{link}/{ids['Trip/Day one.md']}")
        except SystemExit as gave_up:
            failed(str(gave_up))

        reader_token = worker.account(READER)
        worker.sql(f"update users set sync_version = 2 where email = '{READER}'")
        reader = device(browser, "reader", ORIGIN + link, reader_token)
        showing(reader, "reader", trip)
        address(reader, "reader", link)
        sidebar(reader, "reader", names, ("Hide left sidebar", BACK))
        first_look(reader, "reader", True)
        DRIVE.shot(reader, "reader-folder")
        choose(reader, "Day one")
        showing(reader, "reader", ids["Trip/Day one.md"])
        address(reader, "reader", f"{link}/{ids['Trip/Day one.md']}")
        choose(reader, "Day two")
        showing(reader, "reader", day_two)
        own_words_only(reader, "reader", "Up the hill.")
        reader.get_by_role("button", name=BACK).click()
        try:
            wait_for(
                reader,
                "() => location.pathname === '/' && !document.querySelector('[data-shared-sidebar]')"
                " && !!document.querySelector('[data-sidebar]')"
                " && !window.ordenApp.workspace.tabs.some((one) => one.note.shared)",
                "[reader] the account's own space again",
            )
            say("[reader] Back to my space puts the link away and shows the account's own sidebar")
            DRIVE.shot(reader, "reader-back")
        except SystemExit as gave_up:
            failed(str(gave_up))

        lone_link = link_to(worker, token, space["id"], ids["Lone.md"], "write")
        lone = device(browser, "lone", ORIGIN + lone_link)
        showing(lone, "lone", ids["Lone.md"])
        address(lone, "lone", lone_link)
        lone.wait_for_timeout(1500)
        if lone.evaluate("() => !!document.querySelector('[data-shared-sidebar]')"):
            failed("a note shared with nothing inside has a sidebar")
        if not lone.locator(".cm-content[contenteditable=true]").count():
            failed("[lone] a guest who may write cannot write in the note")
        own_words_only(lone, "lone", "A note on its own.")
        DRIVE.shot(lone, "lone-note")
        lone_phone = device(browser, "lone phone", ORIGIN + lone_link, wide=False)
        showing(lone_phone, "lone phone", ids["Lone.md"])
        own_words_only(lone_phone, "lone phone", "A note on its own.")
        DRIVE.shot(lone_phone, "lone-phone-note")

        empty_link = link_to(worker, token, space["id"], ids["Empty/Empty.md"])
        empty = device(browser, "empty", ORIGIN + empty_link)
        showing(empty, "empty", ids["Empty/Empty.md"])
        try:
            wait_for(empty, "() => !!document.querySelector('[data-shared-folder] [role=tree] .row')", "[empty] the folder view")
            say("[empty] a folder with no words of its own shows what is in it")
            DRIVE.shot(empty, "empty-folder")
            empty.locator("[data-shared-folder] [role=tree] .row", has_text="Inside").first.click()
            showing(empty, "empty", ids["Empty/Inside.md"])
        except SystemExit as gave_up:
            failed(str(gave_up))
    if wrong:
        print("\nFAILED", flush=True)
        for one in wrong:
            print(f"  - {one}", flush=True)
        return 1
    print("\na shared link keeps its address, and a shared folder note shows its notes beside it", flush=True)
    return 0
sys.exit(main())
