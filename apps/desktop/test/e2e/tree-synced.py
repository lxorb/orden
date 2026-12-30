import json
import time
from collections.abc import Callable
from typing import Any
import harness
import kit
from harness import Drive
from tree_kit import go, holds, row, unfold, write

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
SHEET = '{"nodes":[{"id":"p1","type":"group","x":-397,"y":0,"width":794,"height":1123,"label":"Page 1"}],"edges":[],"orden":{"version":1,"pages":[{"id":"p1","paper":"a4","pattern":"blank"}]}}'
TRIP = {
    "Plan.md": "The plan.\n",
    "Trip/Trip.md": "The trip.\n",
    "Trip/Map.md": "The map.\n",
    "Board.canvas": '{"nodes":[],"edges":[]}',
    "Lecture.pages": SHEET,
}
MANY = {f"Note {at:02d}.md": f"note {at}\n" for at in range(1, 61)}
HELD = "(() => { const ws = window.ordenApp.workspace; return JSON.stringify([ws.picked.paths, document.activeElement?.dataset?.path ?? null]) })()"
ORDER = "window.ordenApp.workspace.shownTree.children.map((one) => one.name)"
MOVE = """async ([names, from, into]) => {
  const ws = window.ordenApp.workspace
  const root = (name) => ws.spaces.find((one) => one.name === name).root
  await ws.moveMany(names.map((one) => `${root(from)}/${one}`), root(into), false, true)
}"""
ARRIVE = """async (token) => {
  const { account } = window.ordenApp
  const who = await (await fetch('/v1/me', { headers: { authorization: `Bearer ${token}` } })).json()
  await account.arrive(account.question(), token, who)
  await account.settling.done()
}"""
Held = dict[str, dict[str, str]]
def account(who: str, spaces: Held, owes_setup: bool = False) -> str:
    token = WORKER.account(f"{who}@example.com", owes_setup=owes_setup)
    for name, notes in spaces.items():
        space = WORKER.request("/v1/spaces", token, {"name": name})["space"]["id"]
        for path, content in notes.items():
            WORKER.request(f"/v1/spaces/{space}/notes", token, {"path": path, "content": content})
    return token
def held(token: str) -> Held:
    found: Held = {}
    for space in WORKER.request("/v1/spaces", token)["spaces"]:
        listed = WORKER.request(f"/v1/spaces/{space['id']}/changes?since=0", token)["notes"]
        found[space["name"]] = {
            one["path"]: WORKER.request(f"/v1/notes/{one['id']}", token).get("content") or "" for one in listed if not one.get("deleted")
        }
    return found
def reaches(token: str, want: Callable[[Held], bool], what: str, patience: float = 60) -> None:
    until = time.monotonic() + patience
    while not want(held(token)):
        if time.monotonic() > until:
            DRIVE.wrong(f"the account never held {what}: {held(token)}")
            return
        time.sleep(0.5)
def opened(browser: Any, token: str, space: str, want: list[str], **options: Any) -> Any:
    page = WORKER.page(browser, token, **{**kit.DESK, **options})
    DRIVE.wait_for(page, f"window.ordenApp.workspace.spaces.some((one) => one.name === '{space}')", f"the space {space}", 60)
    go(DRIVE, page, space)
    unfold(page)
    if want:
        holds(DRIVE, page, want, f"{space} on a new device")
    return page
def types(page: Any, words: str) -> None:
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type(words, delay=10)
def reads(page: Any, words: str, what: str) -> None:
    DRIVE.waited(page, f"(window.ordenApp.workspace.active?.doc ?? '').includes({json.dumps(words)})", what, 60)
@DRIVE.part(bare=True)
def live(browser) -> None:
    token = account("live", {"Live": {**MANY, "Archive/Old.md": "old\n"}})
    start = [*MANY, "Archive/Old.md"]
    small = {"viewport": {"width": 1100, "height": 560}}
    reader, other = (opened(browser, token, "Live", start, **small) for _ in range(2))
    row(reader, "Note 01.md").hover()
    for _ in range(40):
        if row(reader, "Note 35.md").count() and row(reader, "Note 35.md").bounding_box()["y"] < 400:
            break
        reader.mouse.wheel(0, 100)
        reader.wait_for_timeout(50)
    reader.mouse.move(800, 300)
    reader.evaluate("() => window.ordenApp.workspace.picked.select('/Live/Note 35.md')")
    row(reader, "Note 35.md").focus()
    top = row(reader, "Note 35.md").bounding_box()["y"]
    def changed(call: str, script: str, name: str) -> None:
        other.evaluate(f"() => {{ const ws = window.ordenApp.workspace; return {call} }}")
        DRIVE.wait_for(reader, script, f"what the other device did: {call}", 60)
        said = json.dumps(json.dumps([[f"/Live/{name}"], f"/Live/{name}"], separators=(",", ":")))
        if not DRIVE.waited(reader, f"{HELD} === {said}", f"{name} still chosen and focused after {call}", 5):
            harness.say(f"chosen and focused instead: {reader.evaluate(HELD)}")
    changed("ws.rename('/Live/Note 05.md', 'Zed 05.md')", "window.ordenApp.workspace.entryAt('/Live/Zed 05.md')", "Note 35.md")
    now = row(reader, "Note 35.md").bounding_box()["y"]
    DRIVE.check(abs(now - top) <= 1, f"the row in view moved from {top} to {now} when one above the view was renamed")
    changed("ws.move('/Live/Note 33.md', '/Live/Archive')", "window.ordenApp.workspace.entryAt('/Live/Archive/Note 33.md')", "Note 35.md")
    changed("ws.rename('/Live/Note 35.md', 'Note 35b.md')", "window.ordenApp.workspace.entryAt('/Live/Note 35b.md')", "Note 35b.md")
    names = other.evaluate(f"() => {ORDER}")
    names.remove("Note 40.md")
    names.insert(names.index("Note 31.md") + 1, "Note 40.md")
    changed(f"ws.arranged.set('/Live', {json.dumps(names)})", f"{ORDER}.indexOf('Note 40.md') === {ORDER}.indexOf('Note 31.md') + 1", "Note 35b.md")
@DRIVE.part(bare=True)
def moved(browser) -> None:
    token = account("mover", {"Home": TRIP, "Work": {}})
    every = sorted(TRIP)
    def stand(page: Any, home: list[str], work: list[str], when: str) -> None:
        for name, want in (("Home", home), ("Work", work)):
            go(DRIVE, page, name)
            holds(DRIVE, page, want, f"{name} {when}")
    def kept(home: list[str], work: list[str], when: str) -> None:
        reaches(token, lambda now: (sorted(now["Home"]), sorted(now["Work"])) == (home, work), f"what was moved, {when}")
    desk = opened(browser, token, "Home", every)
    names = ["Plan.md", "Trip", "Board.canvas", "Lecture.pages"]
    DRIVE.open_note(desk, "Plan")
    types(desk, " Typed before the move.")
    desk.evaluate(MOVE, [names, "Home", "Work"])
    stand(desk, [], every, "right after the move")
    DRIVE.open_note(desk, "Plan")
    types(desk, " Typed after the move.")
    kept([], every, "after the move")
    reaches(token, lambda now: "Typed after the move." in now["Work"].get("Plan.md", ""), "the words typed after the move")
    desk.reload(wait_until="domcontentloaded")
    DRIVE.ready(desk)
    stand(desk, [], every, "after a restart")
    second = opened(browser, token, "Work", every)
    stand(second, [], every, "on another device")
    DRIVE.open_note(second, "Plan")
    for words in ("The plan.", "Typed before the move.", "Typed after the move."):
        reads(second, words, f"{words!r} on another device")
    desk.evaluate(MOVE, [names, "Work", "Home"])
    stand(desk, every, [], "once moved back")
    kept(every, [], "once moved back")
    desk.evaluate("() => window.ordenApp.workspace.undoFileAction()")
    stand(desk, [], every, "once the move back was undone")
    kept([], every, "once the move back was undone")
@DRIVE.part(bare=True)
def renamed(browser) -> None:
    token = account("renamer", {"Plans": {"Together.md": "the first line\n", "Board.canvas": "{}"}})
    one, two = (opened(browser, token, "Plans", ["Board.canvas", "Together.md"]) for _ in range(2))
    for page in (one, two):
        DRIVE.open_note(page, "Together")
    def crosses(writer: Any, reader: Any, words: str) -> None:
        types(writer, f"\n{words}")
        reads(reader, words, f"{words!r} on the other device")
    crosses(one, two, "before the rename")
    one.evaluate("() => window.ordenApp.settings.show('space', window.ordenApp.workspace.activeSpace.root)")
    one.get_by_role("button", name="Edit name").click()
    one.keyboard.press("Control+a")
    one.keyboard.type("Renamed")
    one.keyboard.press("Enter")
    DRIVE.wait_for(one, "window.ordenApp.workspace.tabs.some((tab) => tab.path === '/Renamed/Together.md')", "the open note to move with its space")
    one.evaluate("() => { window.ordenApp.settings.open = false }")
    DRIVE.open_note(one, "Together")
    crosses(one, two, "after the rename")
    crosses(two, one, "and back again")
    said = ("the first line", "before the rename", "after the rename", "and back again")
    reaches(token, lambda now: all(words in now.get("Renamed", {}).get("Together.md", "") for words in said), "every word under the new name")
    DRIVE.check("Plans" not in held(token), "the account still has a space of the old name")
    fresh = opened(browser, token, "Renamed", ["Board.canvas", "Together.md"])
    row(fresh, "Board.canvas").click()
    fresh.locator(".canvas:visible").first.wait_for()
@DRIVE.part(bare=True)
def switched(browser) -> None:
    alice, bob = account("alice", {"Alice private": {}}, owes_setup=True), account("bob", {"Bob private": {}})
    page = DRIVE.page(browser, **kit.DESK)
    page.add_init_script(
        "if (!sessionStorage.getItem('drive')) { sessionStorage.setItem('drive', '1');"
        f" localStorage.setItem('orden:session', {json.dumps(alice)}) }}"
    )
    DRIVE.open(page, origin=WORKER.origin)
    def become(token: str, space: str, never: str) -> None:
        page.evaluate("() => window.ordenApp.account.signOut()")
        DRIVE.wait_for(page, "!window.ordenApp.account.signedIn", "the device signed out", 60)
        page.evaluate(ARRIVE, token)
        DRIVE.wait_for(page, f"window.ordenApp.workspace.spaces.some((one) => one.name === '{space}')", f"the space {space}", 60)
        go(DRIVE, page, space)
        names = page.evaluate("() => window.ordenApp.workspace.spaces.map((one) => one.name)")
        DRIVE.check(never not in names, f"{space}'s owner sees {never} on this device: {names}")
    DRIVE.wait_for(page, "window.ordenApp.workspace.spaces.some((one) => one.name === 'Alice private')", "the space of Alice", 60)
    go(DRIVE, page, "Alice private")
    write(page, {"One.md": "alice secret one\n"})
    reaches(alice, lambda now: "One.md" in now["Alice private"], "what Alice wrote")
    write(page, {"Two.md": "alice secret two\n"})
    become(bob, "Bob private", "Alice private")
    write(page, {"Three.md": "bob words\n"})
    reaches(bob, lambda now: "Three.md" in now["Bob private"], "what Bob wrote")
    DRIVE.check("alice" not in json.dumps(held(bob)), f"the words of Alice reached the account of Bob: {held(bob)}")
    alice = WORKER.account("alice@example.com", owes_setup=True)
    become(alice, "Alice private", "Bob private")
    holds(DRIVE, page, ["One.md", "Two.md"], "the space of Alice when Alice is back")
    want = {"One.md": "alice secret one\n", "Two.md": "alice secret two\n"}
    reaches(alice, lambda now: now["Alice private"] == want, "all Alice wrote, once")
    DRIVE.check("bob" not in json.dumps(held(alice)), f"the words of Bob reached the account of Alice: {held(alice)}")
raise SystemExit(DRIVE.play("files moved, renamed and put in order reach every device, and accounts stay apart", start=WORKER.start))
