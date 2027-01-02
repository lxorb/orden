import hashlib
import json
import uuid

import harness
import kit
from online_kit import AWAKE, JOIN, Online

from harness import Drive

DRIVE = Drive(__file__, served=False)
BUDGET = 1500
WORKER = Online(DRIVE)
OPENING = "# Together\n\nthe first line\n"
ROLE = "document.querySelector('.cm-content')?.getAttribute('contenteditable')"
ROWS = "[data-shared-sidebar] [role=tree] .row"
SIDE = "document.querySelector('[data-shared-sidebar] aside')?.parentElement"
SURFACE = "window.ordenApp.rooms.planes.get(window.ordenApp.workspace.active?.note.key)"
PUT_DOWN = f"""(words) => {{
  const on = {SURFACE}
  const card = {{ id: words, type: 'text', text: words, x: 80, y: 120, width: 160, height: 60 }}
  on.edit((held) => ({{ ...held, nodes: [...held.nodes, card] }}))
}}"""


TABS = "() => window.ordenApp.workspace.tabs.map((tab) => tab.name)"


def members(page):
    root = page.evaluate("() => window.ordenApp.workspace.activeSpace.root")
    page.evaluate("(root) => window.ordenApp.settings.show('members', root)", root)
    pane = page.locator('[role="region"][aria-label="Settings"] .pane')
    pane.get_by_label("Add people by email").wait_for()
    return pane


def note_share(page):
    page.locator("[data-note-head] button.act", has_text="Share").click()
    sheet = page.get_by_role("dialog", name="Share")
    sheet.get_by_label("Add people by email").wait_for()
    return sheet


def shut(page) -> None:
    page.evaluate("() => (window.ordenApp.settings.open = false)")


def invites(scope, address: str) -> None:
    scope.get_by_label("Add people by email").fill(address)
    scope.get_by_role("button", name="Invite").click()
    scope.locator(".row.person", has_text=address).wait_for()


def picks(page, scope, label: str, option: str) -> None:
    scope.locator(".access").get_by_role("combobox", name=label).click()
    page.get_by_role("listbox", name=label).get_by_role("option", name=option, exact=True).click()
    scope.locator(".access").get_by_role("combobox", name=label).filter(has_text=option).wait_for()


def copied(page, scope) -> str:
    page.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=WORKER.origin)
    scope.get_by_role("button", name="Copy link").click()
    scope.get_by_role("button", name="Copied").wait_for()
    return page.evaluate("() => navigator.clipboard.readText()").split("/join/")[1]


def shared(page, note: str) -> None:
    here = f"window.ordenApp.workspace.active?.note.shared === {json.dumps(note)}"
    DRIVE.wait_for(page, here, "the shared file open")


def bare(page) -> None:
    DRIVE.check(not page.locator("[data-chrome], .strip").count(), "a guest with one file sees the app round it")


def caret(page, name: str) -> None:
    page.locator(".cm-orden-caret-name", has_text=name).first.wait_for(state="attached")


def spaceless(page, name: str) -> None:
    gone = f"!window.ordenApp.workspace.spaces.some((one) => one.name === {json.dumps(name)})"
    DRIVE.wait_for(page, gone, f"{name} to go", 60)


@DRIVE.part(bare=True)
def invited(browser) -> None:
    [token] = WORKER.people("Ann")
    space, _ = WORKER.space(token, "Garden", {"together.md": OPENING})
    owner = WORKER.at(browser, token, "Garden", "together.md")
    invites(members(owner), "writer@example.com")
    link = WORKER.waits_for_mail("writer@example.com", JOIN, "the invitation").group(1)
    shut(owner)
    already = len(WORKER.written())
    writer = WORKER.follows(browser, link)
    signed = "() => window.ordenApp.account.signedIn"
    DRIVE.check(not writer.evaluate(signed), "the mailed link alone signed somebody in")
    WORKER.types_code(writer, "writer@example.com", already)
    WORKER.into(writer, "Garden")
    WORKER.opens(writer, "together.md")
    WORKER.meet(owner, writer)
    WORKER.types(owner, "from the owner")
    WORKER.types(writer, "from the writer ", top=True)
    for page in (owner, writer):
        WORKER.reads(page, "from the owner", "from the writer")
    caret(owner, "writer")
    WORKER.keeps(owner, token, space, "from the owner", "from the writer")
    spent = WORKER.follows(browser, link)
    spent.get_by_text("That link does not open anything").wait_for()
    DRIVE.check(not spent.evaluate(signed), "a used invitation signed somebody in")
    WORKER.request(f"/v1/spaces/{space}/share/members/writer@example.com", token, method="DELETE")
    spaceless(writer, "Garden")


@DRIVE.part(bare=True)
def by_link(browser) -> None:
    [token] = WORKER.people("Bea")
    space, notes = WORKER.space(token, "Kitchen", {"together.md": OPENING})
    owner = WORKER.at(browser, token, "Kitchen", "together.md")
    pane = members(owner)
    picks(owner, pane, "General access", "Anyone with the link")
    picks(owner, pane, "Role", "Can edit")
    link = copied(owner, pane)
    shut(owner)
    told = {key: value for key, value in WORKER.request(f"/v1/join/{link}").items() if value}
    DRIVE.check(told == {"kind": "link", "space": "Kitchen", "signIn": True}, f"the link tells a stranger {told}")
    let = harness.request(f"/v1/join/{link}", None, {"device": "Windows"}, refused=True)
    DRIVE.check(let.get("status") == 403, f"the link let a stranger in: {let}")

    writer = WORKER.follows(browser, link)
    writer.locator("input[type=email]").wait_for()
    DRIVE.check("the first line" not in writer.locator("body").inner_text(), "the space shows before anybody signed in")
    WORKER.signs_in(writer, "bylink@example.com")
    WORKER.into(writer, "Kitchen")
    WORKER.opens(writer, "together.md")
    WORKER.types(writer, "from the link")
    WORKER.reads(owner, "from the link")
    WORKER.keeps(owner, token, space, "from the link")

    picks(owner, members(owner), "Role", "Can view")
    shut(owner)
    reader = WORKER.follows(browser, link)
    WORKER.signs_in(reader, "reader@example.com")
    WORKER.into(reader, "Kitchen")
    WORKER.opens(reader, "together.md")
    WORKER.reads(reader, "from the link")
    DRIVE.wait_for(reader, f"{ROLE} === 'false'", "the note read only")
    reader.locator(".cm-content").first.click()
    reader.keyboard.type("this goes nowhere")
    WORKER.types(owner, " and once more")
    WORKER.reads(reader, "and once more")
    held = str(WORKER.keeps(owner, token, space, "and once more")) + WORKER.words(owner) + WORKER.words(reader)
    DRIVE.check("goes nowhere" not in held, f"what a reader typed is in the note: {held}")
    mine = reader.evaluate("() => localStorage.getItem('orden:session')")
    sent = {"content": "taken over"}
    said = harness.request(f"/v1/notes/{notes['together.md']}", mine, sent, "PUT", refused=True)
    DRIVE.check(said.get("status") == 403, f"the account took a reader's words: {said}")

    pane = members(owner)
    picks(owner, pane, "General access", "Only people invited")
    asks = copied(owner, pane)
    shut(owner)
    closed = harness.request(f"/v1/join/{link}", refused=True)
    DRIVE.check(closed.get("status") == 404, f"the closed link still leads somewhere: {closed}")
    waiting = WORKER.follows(browser, asks)
    WORKER.signs_in(waiting, "asking@example.com")
    waiting.get_by_text("Waiting for Bea").wait_for()
    spaceless(waiting, "Kitchen")
    asking = members(owner).locator(".row.person.asking", has_text="asking@example.com")
    asking.get_by_role("button", name="Accept").click()
    WORKER.into(waiting, "Kitchen")
    WORKER.opens(waiting, "together.md")


def held_caret(page, other, side: str) -> None:
    page.locator(".cm-content").first.focus()
    page.keyboard.press("Control+Home" if side == "below" else "Control+End")
    other.locator(".cm-content").first.focus()
    other.keyboard.press("Control+End" if side == "below" else "Control+Home")
    name = page.locator(".cm-orden-held .cm-orden-held-name").first
    name.wait_for()
    DRIVE.check(name.inner_text().strip() == "Ivo", f"the caret out of sight {side} is called {name.inner_text()!r}")
    name.click()
    name.wait_for(state="detached")
    seen = """(() => {
      const box = document.querySelector('.cm-orden-caret')?.getBoundingClientRect()
      return !!box && box.top >= 0 && box.bottom <= innerHeight
    })()"""
    DRIVE.wait_for(page, seen, "the page to go to the other caret")


@DRIVE.part(bare=True)
def at_the_same_time(browser) -> None:
    ann, ivo = WORKER.people("Hedy", "Ivo")
    long = "# Long\n\n" + "".join(f"Paragraph {at} of a long note.\n\n" for at in range(200))
    space, _ = WORKER.space(ann, "Office", {"together.md": OPENING, "long.md": long})
    WORKER.member(ann, space, ivo)
    one, two = (WORKER.at(browser, token, "Office", "together.md") for token in (ann, ivo))
    WORKER.meet(one, two)
    for page, keys in ((one, "Control+End"), (two, "Control+Home")):
        page.locator(".cm-content").first.focus()
        page.keyboard.press(keys)
    for left, right in zip("written by Hedy at once", "written by Ivo at once.", strict=True):
        one.keyboard.type(left)
        two.keyboard.type(right)
    for page in (one, two):
        WORKER.reads(page, "written by Hedy at once", "written by Ivo at once.")
    caret(one, "Ivo")
    caret(two, "Hedy")
    WORKER.agreed(ann, space, one, two)
    for page in (one, two):
        WORKER.opens(page, "long.md")
    WORKER.meet(one, two)
    held_caret(one, two, "below")
    held_caret(one, two, "above")


@DRIVE.part(bare=True)
def one_note(browser) -> None:
    ann, dora = WORKER.people("Cleo", "Dora")
    space, notes = WORKER.space(ann, "Solo", {"one.md": "# One\n\nshared alone\n", "next.md": "# Next\n\nprivate\n"})
    WORKER.member(ann, space, dora, notes["one.md"])
    owner = WORKER.at(browser, ann, "Solo", "one.md")
    sheet = note_share(owner)
    picks(owner, sheet, "General access", "Anyone with the link")
    picks(owner, sheet, "Role", "Can edit")
    link = copied(owner, sheet)
    owner.keyboard.press("Escape")

    for left_behind in ("", "a-session-that-ended"):
        first = WORKER.follows(browser, link, left_behind, first_look=True, **kit.DESK)
        shared(first, notes["one.md"])
        WORKER.reads(first, "shared alone")
        DRIVE.check(first.evaluate(TABS) == ["one"], f"more was opened than the link: {first.evaluate(TABS)}")
        first.context.close()
    nowhere = WORKER.follows(browser, "0" * 32, first_look=True, **kit.DESK)
    DRIVE.wait_for(nowhere, f"({TABS})().length === 1", "the first note under a link that leads nowhere")
    nowhere.context.close()

    stale = DRIVE.page(browser, first_look=True, **kit.DESK)
    left_by_a_newer_build(stale)
    stale.goto(f"{WORKER.origin}/join/{link}", wait_until="domcontentloaded")
    shared(stale, notes["one.md"])
    WORKER.reads(stale, "shared alone")
    stale.context.close()

    guest = WORKER.follows(browser, link)
    shared(guest, notes["one.md"])
    guest.locator(".cm-content").wait_for()
    bare(guest)
    token = guest.evaluate("() => localStorage.getItem('orden:session')")
    beside = harness.request(f"/v1/notes/{notes['next.md']}", token, refused=True)
    DRIVE.check(token and beside.get("status") == 404, f"a guest of one note reaches the note beside it: {beside}")
    guest.locator(".guest-corner button.who").click()
    corner = guest.get_by_role("dialog", name="Account")
    corner.get_by_label("Your name").fill("Grace")
    corner.get_by_label("Your name").press("Enter")
    DRIVE.wait_for(guest, "window.ordenApp.account.guest?.name === 'Grace'", "the guest's name")
    guest.keyboard.press("Escape")
    WORKER.reads(guest, "shared alone")
    WORKER.meet(owner, guest)
    WORKER.types(guest, "from the guest")
    WORKER.reads(owner, "from the guest")
    caret(owner, "Grace")
    guest.reload()
    shared(guest, notes["one.md"])
    guest.locator(".guest-corner button.who").click()
    corner.get_by_role("button", name="Sign in").click()
    WORKER.signs_in(guest, "grace@example.com")
    shared(guest, notes["one.md"])
    guest.locator(".guest-corner").wait_for(state="detached")

    member = WORKER.page(browser, dora, **kit.DESK)
    DRIVE.wait_for(member, "window.ordenApp.sharedWithYou.items.length === 1", "the file shared with them")
    spaceless(member, "Solo")
    member.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    member.locator("aside .head button.name").click()
    member.locator(".spaces .held .orden-row", has_text="one").first.click()
    shared(member, notes["one.md"])
    WORKER.reads(member, "shared alone")
    WORKER.types(member, "from the member ", top=True)
    WORKER.reads(owner, "from the member", "from the guest")
    WORKER.keeps(owner, ann, space, "from the member", "from the guest")
    WORKER.request(f"/v1/spaces/{space}/share/members/dora@example.com?item={notes['one.md']}", ann, method="DELETE")
    DRIVE.wait_for(member, "!window.ordenApp.workspace.tabs.some((tab) => tab.note.shared)", "the tab to close")


def left_by_a_newer_build(page) -> None:
    loads = []
    entry = '<script type="module" src="/assets/index-newer.js"></script>'

    def old(route, answer: dict) -> None:
        if len(loads) > 1:
            route.continue_()
        else:
            route.fulfill(**answer)

    page.on("request", lambda one: loads.append(one.url) if one.is_navigation_request() else None)
    page.context.route("**/assets/one-file-*.js", lambda route: old(route, {"status": 404}))
    page.context.route(f"{WORKER.origin}/", lambda route: old(route, {"content_type": "text/html", "body": entry}))


NARROW = {"viewport": {"width": 480, "height": 700}}
SMALL = {**kit.PHONE, "viewport": {"width": 320, "height": 640}}
HEAD_APART = """() => {
  const box = (one) => one.getBoundingClientRect()
  const corner = box(document.querySelector('[data-back-home], .guest-corner button.who'))
  const head = document.querySelector('.chat-tab .head')
  const middle = (one) => (one.top + one.bottom) / 2
  return [...head.querySelectorAll('.mark, .name, button')].filter((one) => one.checkVisibility()).flatMap((one) => {
    const at = box(one)
    const told = []
    if (at.left < corner.right - 0.5 && at.right > corner.left + 0.5) told.push('lies under the corner')
    if (at.left < box(head).left - 0.5 || at.right > box(head).right + 0.5) told.push('leaves the head')
    if (Math.abs(middle(at) - middle(corner)) > 1.5) told.push(`stands ${middle(at) - middle(corner)} px off the line`)
    return told.map((words) => `${one.getAttribute('aria-label') ?? one.className} ${words}`)
  })
}"""


def columns_clear(page, who: str) -> None:
    for label, opens in (("Members", ".head .people"), ("Replies", ".message button.replies")):
        page.locator(f".chat-tab .main {opens}").first.click()
        column = page.locator(f".chat-tab aside[aria-label={label}]")
        column.wait_for()
        DRIVE.settled(page)
        covered = harness.floats_clear(page)
        DRIVE.check(not covered, f"{who} at {page.viewport_size}, {label}: {covered}")
        column.get_by_role("button", name="Close", exact=True).click()
        column.wait_for(state="detached")


def posts(page, other, words: str) -> None:
    page.locator(".chat-tab .main .composer .cm-content").click()
    page.keyboard.type(words)
    page.keyboard.press("Enter")
    other.locator(".chat-tab .main .message .body", has_text=words).wait_for()


@DRIVE.part(bare=True)
def drawings_and_chats(browser) -> None:
    token, chatless = WORKER.people("Emil", "Noa")
    canvas = '{"orden":{"version":1},"nodes":[],"edges":[]}'
    page = '{"nodes":[{"id":"p1","type":"page","x":0,"y":0,"width":794,"height":1123}],"edges":[]}\n'
    space, notes = WORKER.space(token, "Kinds", {"Board.canvas": canvas, "Deck.pages": page})
    WORKER.chats_on(token, space)
    owner = DRIVE.page(browser, **kit.DESK)
    owner.context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    DRIVE.open(owner, origin=WORKER.origin)
    WORKER.into(owner, "Kinds")
    for path, note in notes.items():
        WORKER.opens(owner, path)
        guest = WORKER.follows(browser, WORKER.link(token, space, note))
        shared(guest, note)
        bare(guest)
        for one in (owner, guest):
            DRIVE.wait_for(one, f"{SURFACE}?.shared", f"{path} live")
        for source, other, words in ((owner, guest, f"owner on {path}"), (guest, owner, f"guest on {path}")):
            source.evaluate(PUT_DOWN, words)
            there = f"{SURFACE}.canvas.nodes.some((one) => one.text === {json.dumps(words)})"
            DRIVE.wait_for(other, there, f"the card {words!r} on the other side")

    DRIVE.wait_for(owner, "window.ordenApp.chats().then((one) => one.chats.ready)", "the chats")
    owner.evaluate(
        "async () => { const one = await window.ordenApp.chats();"
        " await one.makeChat(window.ordenApp.workspace.activeSpace.root, 'Talk') }"
    )
    asked = f"select file_id from chats where space_id = '{space}' and file_id is not null"
    [row] = WORKER.until(owner, lambda: WORKER.query(asked), "the chat on the account")
    owner.locator(".chat-tab .main .composer .cm-content").click()
    owner.keyboard.type("Who comes?")
    owner.keyboard.press("Enter")
    owner.locator(".chat-tab .main .message", has_text="Who comes?").hover()
    owner.locator(".chat-tab [role=toolbar] button[aria-label='Reply']").click()
    owner.locator(".chat-tab aside.replies .composer .cm-content").click()
    owner.keyboard.type("I do")
    owner.keyboard.press("Enter")
    owner.locator(".chat-tab .main .message button.replies").wait_for()
    owner.locator(".chat-tab aside.replies").get_by_role("button", name="Close", exact=True).click()
    for name, session in (("a guest", ""), ("Noa", chatless)):
        reader = WORKER.follows(browser, WORKER.link(token, space, row["file_id"]), session)
        reader.locator(".chat-tab h2.name", has_text="Talk").wait_for()
        posts(owner, reader, f"hello to {name}")
        bare(reader)
        reader.reload()
        posts(reader, owner, f"hello from {name}")
        for size in (kit.DESK, NARROW, kit.PHONE, SMALL):
            at = WORKER.follows(browser, WORKER.link(token, space, row["file_id"]), session, **size)
            at.locator(".chat-tab .head .people").wait_for()
            at.locator("[data-back-home]" if session else ".guest-corner").wait_for()
            DRIVE.settled(at)
            wrong = at.evaluate(HEAD_APART)
            DRIVE.check(not wrong, f"{name} at {at.viewport_size}: {wrong}")
            columns_clear(at, name)
            at.context.close()
    owner.evaluate("() => window.ordenApp.fullscreen.enter(window.ordenApp.workspace.panes)")
    owner.locator('button.leave[aria-label="Leave fullscreen"]').wait_for()
    for size in (kit.DESK["viewport"], NARROW["viewport"]):
        owner.set_viewport_size(size)
        columns_clear(owner, "the owner in full screen")


def tree(page) -> list[str]:
    return page.locator(f"{ROWS} .orden-row-label").all_inner_texts()


@DRIVE.part(bare=True)
def folder_link(browser) -> None:
    owner, reader = WORKER.people("Finn", "Gus")
    trip = {
        "Trip/Trip.md": "# Trip\n\nWhere we go.\n",
        "Trip/Day one.md": "# Day one\n\nThe train at nine.\n",
        "Trip/Day two.md": "# Day two\n\nUp the hill.\n",
        "Trip/Map/Map.md": "",
        "Trip/Map/North.md": "# North\n\nThe hill.\n",
        "Home.md": "# Home\n\nnot shared\n",
    }
    space, notes = WORKER.space(owner, "Travel", trip)
    link = WORKER.link(owner, space, notes["Trip/Trip.md"], role="read")
    guest = WORKER.follows(browser, link)
    shared(guest, notes["Trip/Trip.md"])
    guest.locator(ROWS, has_text="Day two").wait_for()
    DRIVE.check(sorted(tree(guest)) == ["Day one", "Day two", "Map", "Trip"], f"the shared folder lists {tree(guest)}")
    guest.locator(ROWS, has_text="Day two").click()
    guest.locator(".cm-content", has_text="Up the hill.").wait_for()
    DRIVE.wait_for(guest, f"location.pathname === '/join/{link}/{notes['Trip/Day two.md']}'", "the address of Day two")
    guest.reload()
    guest.locator(".cm-content", has_text="Up the hill.").wait_for()
    DRIVE.check(guest.evaluate(f"() => {ROLE}") == "false", "a guest who may read can type")

    phone = WORKER.follows(browser, f"{link}/{notes['Trip/Day two.md']}", **kit.PHONE)
    phone.locator(".cm-content", has_text="Up the hill.").wait_for()
    DRIVE.wait_for(phone, f"{SIDE}?.inert", "the list out of the way of the note")
    phone.locator("[data-shared-sidebar] [data-side-toggle]").tap()
    DRIVE.wait_for(phone, f"{SIDE}?.inert === false", "the list on the phone")
    phone.locator(ROWS, has_text="Day one").tap()
    phone.locator(".cm-content", has_text="The train at nine.").wait_for()

    signed = WORKER.follows(browser, link, reader)
    signed.get_by_role("button", name="Back to my space").click()
    home = "location.pathname === '/' && !document.querySelector('[data-shared-sidebar]')"
    DRIVE.wait_for(signed, home, "their own space")


def listing(page) -> list[str]:
    return page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          await ws.loadTree()
          const walk = (one) => (one.children ?? []).flatMap((at) => [at.path, ...walk(at)])
          return walk(ws.tree).sort()
        }"""
    )


@DRIVE.part(bare=True)
def same_tree(browser) -> None:
    ann, hana = WORKER.people("Hugo", "Hana")
    space, _ = WORKER.space(ann, "Tree", {"Links/Links.md": "# Links\n", "Plan.md": "# Plan\n"})
    WORKER.member(ann, space, hana)
    owner, member = WORKER.at(browser, ann, "Tree"), WORKER.at(browser, hana, "Tree")
    paper = kit.pdf([["A sheet"]])
    digest = hashlib.sha256(paper).hexdigest()
    head = {"authorization": f"Bearer {ann}", "content-type": "application/pdf"}
    owner.request.put(f"{WORKER.origin}/v1/blobs/{digest}", data=paper, headers=head)
    empty = {"t": "mkdir", "name": "Empty"}
    sheet = {"t": "create", "kind": "file", "name": "Sheet.pdf", "hash": digest}
    ops = [{"op": uuid.uuid4().hex, "id": uuid.uuid4().hex, "parent": None, "seen": 0, **one} for one in (empty, sheet)]
    WORKER.request(f"/v2/spaces/{space}/ops", WORKER.account("hugo@example.com"), {"ops": ops})
    wanted = {"/Tree/Empty", "/Tree/Sheet.pdf", "/Tree/Links", "/Tree/Plan.md"}
    for page in (owner, member):
        WORKER.until(page, lambda page=page: wanted <= set(listing(page)), "the folder and the PDF")
    DRIVE.check(listing(owner) == listing(member), f"the member sees {listing(member)}, the owner {listing(owner)}")


raise SystemExit(DRIVE.play("what is shared opens for those it is shared with", start=WORKER.start, args=AWAKE))
