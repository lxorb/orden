import json

import kit
from online_kit import AWAKE, Online

from harness import Drive

DRIVE = Drive(__file__, served=False, warm=False)
BUDGET = 1500
WORKER = Online(DRIVE)
COPY = "(from another device"
AWAY = "(path) => window.ordenApp.sync.engine.engine.awayFiles().some((one) => one.path === path)"
KNOWS = """() => window.ordenApp.sync.engine.engine.core.spaces.values().toArray()
  .map((one) => [one.row.cursor, one.paths().values().toArray()])"""
PAD = "[data-scratchpad-card] .cm-content"
PAD_TAB = '[data-tab="scratchpad"]'
SIDES = "[role=dialog] .sides"
CLOSED = """async ([path, was, now]) => {
  const ws = window.ordenApp.workspace
  await ws.writeNoteText(path, await ws.noteText(path), (await ws.noteText(path)).replace(was, now))
}"""
NOTEBOOK = '{"nodes":[{"id":"p1","type":"page","x":0,"y":0,"width":794,"height":1123}],"edges":[]}\n'


def listed(page, path: str, there: bool = True) -> None:
    held = f"!!window.ordenApp.workspace.entryAt({json.dumps(path)})"
    try:
        DRIVE.wait_for(page, held if there else f"!{held}", f"{path} {'in' if there else 'gone from'} the file list", 20)
    except SystemExit as late:
        raise SystemExit(f"{late}; sync knows {page.evaluate(KNOWS)}") from None


def offline(page) -> None:
    page.wait_for_load_state("networkidle")
    page.context.set_offline(True)


@DRIVE.part(bare=True)
def live(browser) -> None:
    token, other = WORKER.people("Ann", "Bob")
    space, _ = WORKER.space(token, "Live", {"Seed.md": "# Seed\n\nthe seed\n"})
    WORKER.member(token, space, other)
    desk, laptop = (WORKER.at(browser, token, "Live", "Seed.md") for _ in range(2))
    WORKER.does(desk, "await ws.noteFrom('# Made\\n\\nmade here\\n', ws.activeSpace.root)")
    listed(laptop, "/Live/Made.md")
    WORKER.does(desk, "await ws.rename(at('Made.md'), 'Named.md')")
    listed(laptop, "/Live/Named.md")
    listed(laptop, "/Live/Made.md", there=False)
    WORKER.does(desk, "await ws.noteFrom('# keep\\n', at('Folder')); await ws.moveMany([at('Named.md')], at('Folder'))")
    listed(laptop, "/Live/Folder/Named.md")
    WORKER.agreed(token, space, desk, laptop)
    WORKER.does(laptop, "await ws.remove(at('Folder/Named.md'), false)")
    listed(desk, "/Live/Folder/Named.md", there=False)
    WORKER.request(f"/v1/spaces/{space}/notes", other, {"path": "Journal.pages", "content": NOTEBOOK})
    for page in (desk, laptop):
        listed(page, "/Live/Journal.pages")
        WORKER.opens(page, "Seed.md")
    WORKER.types(desk, "typed at the desk")
    WORKER.reads(laptop, "typed at the desk")
    WORKER.types(laptop, " typed on the laptop")
    WORKER.reads(desk, "typed on the laptop")
    WORKER.keeps(desk, token, space, "typed at the desk", "typed on the laptop")
    both = WORKER.agreed(token, space, desk, laptop)
    DRIVE.check("Folder/Named.md" not in both, f"what the laptop deleted is back: {list(both)}")


@DRIVE.part(bare=True)
def by_a_script(browser) -> None:
    [token] = WORKER.people("Ann")
    space, _ = WORKER.space(token, "Script", {"Seed.md": "the seed\n"})
    page = WORKER.at(browser, token, "Script", "Seed.md")
    page.wait_for_load_state("networkidle")
    WORKER.request(f"/v1/spaces/{space}/notes", token, {"path": "Written.md", "content": "by a script\n"})
    listed(page, "/Script/Written.md")


@DRIVE.part(bare=True)
def with_no_live_line(browser) -> None:
    [token] = WORKER.people("Flora")
    space, _ = WORKER.space(token, "Behind a wall", {"Plan.md": "# Plan\n\nthe middle\n"})
    walled = DRIVE.page(browser, **kit.DESK)
    walled.context.route_web_socket("**/v2/**", lambda socket: socket.close())
    walled.context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    DRIVE.open(walled, origin=WORKER.origin)
    WORKER.into(walled, "Behind a wall")
    WORKER.opens(walled, "Plan.md")
    desk = WORKER.at(browser, token, "Behind a wall", "Plan.md")
    WORKER.types(walled, "from behind the wall")
    WORKER.types(desk, "from the desk ", top=True)
    [words] = WORKER.agreed(token, space, walled, desk).values()
    for one in ("from behind the wall", "from the desk"):
        DRIVE.check(words.count(one) == 1, f"{one!r} is {words.count(one)} times in {words!r}")


@DRIVE.part(bare=True)
def versions(browser) -> None:
    [token] = WORKER.people("Cleo")
    space, _ = WORKER.space(token, "Drafts", {"Draft.md": "# Draft\n\nthe first thought\n"})
    WORKER.stop()
    WORKER.sql("update note_versions set at = at - 600000;")
    WORKER.start()
    desk, laptop = (WORKER.at(browser, token, "Drafts", "Draft.md") for _ in range(2))
    WORKER.types(laptop, "a second thought")
    WORKER.keeps(laptop, token, space, "a second thought")
    WORKER.reads(desk, "a second thought")
    desk.locator('[data-note-head] button[aria-label="More"]').click()
    desk.get_by_role("menuitem", name="Version history").click()
    desk.locator(".updates button").last.click()
    first = desk.locator(".view .page", has_text="the first thought")
    first.filter(has_not_text="a second thought").wait_for()
    desk.get_by_role("button", name="Restore this version").click()
    gone = "!window.orden.state.doc.toString().includes('a second thought')"
    for page in (desk, laptop):
        DRIVE.wait_for(page, gone, "the first version back")
        WORKER.reads(page, "the first thought")


def day(at: int) -> str:
    return f"# Day {at}\n\nMorning {at} and the trains.\n\nMeeting {at} after lunch.\n\nEvening {at} walk home.\n"


@DRIVE.part(bare=True)
def days_offline(browser) -> None:
    [token] = WORKER.people("Dan")
    names = [f"Day {at}.md" for at in range(8)]
    space, _ = WORKER.space(token, "Days", {name: day(at) for at, name in enumerate(names)})
    away, desk = (WORKER.at(browser, token, "Days") for _ in range(2))
    WORKER.agreed(token, space, away, desk)
    offline(away)
    mine, theirs = {}, {}
    for at, name in enumerate(names):
        if at < 6:
            mine[name] = f"Morning {at} on the train, written away."
            away.evaluate(CLOSED, [f"/Days/{name}", f"Morning {at} and the trains.", mine[name]])
        if at < 3:
            theirs[name] = f"Evening {at} at home, written at the desk."
            desk.evaluate(CLOSED, [f"/Days/{name}", f"Evening {at} walk home.", theirs[name]])
        if at >= 6:
            mine[name] = f"The train to track {at} left while everybody was asleep, written away."
            theirs[name] = f"Budget {at} was cut in half and nobody objected, written at the desk."
            away.evaluate(CLOSED, [f"/Days/{name}", f"Meeting {at} after lunch.", mine[name]])
            desk.evaluate(CLOSED, [f"/Days/{name}", f"Meeting {at} after lunch.", theirs[name]])
    WORKER.does(away, "await ws.noteFrom('# Made away\\n\\nnobody has seen this\\n', ws.activeSpace.root)")
    WORKER.does(away, "await ws.rename(at('Made away.md'), 'Named away.md')")
    WORKER.does(away, "await ws.remove(at('Named away.md'), false); await ws.undoFileAction()")
    there = WORKER.keeps(desk, token, space, *theirs.values())
    DRIVE.check(not any(one in str(there) for one in mine.values()), "what was written offline is already on the account")
    away.context.set_offline(False)
    marks = away.locator('.row [aria-label="Waiting for you"]')
    WORKER.until(away, lambda: marks.count() == 2, "both notes written over on both sides to ask")
    WORKER.opens(away, "Day 6.md")
    away.locator(SIDES).wait_for()
    said = away.locator(SIDES).inner_text()
    DRIVE.check("asleep" in said and "Budget 6" in said, f"the question does not show both sides: {said!r}")
    away.keyboard.press("Escape")
    away.locator(SIDES).wait_for(state="detached")
    away.locator('.tab [aria-label="Waiting for you"]').wait_for()
    DRIVE.check(mine["Day 6.md"] in WORKER.words(away), "Escape changed the note")
    WORKER.opens(away, "Day 7.md")
    away.locator(".side .keep").nth(0).click()
    away.locator(SIDES).wait_for(state="detached")
    WORKER.opens(away, "Day 6.md")
    away.locator(SIDES).wait_for()
    away.get_by_role("button", name="Keep both").click()
    away.locator(SIDES).wait_for(state="detached")
    kept = WORKER.agreed(token, space, away, desk)
    DRIVE.check(mine["Day 7.md"] in kept["Day 7.md"], f"Keep did not send this device's words up: {kept['Day 7.md']!r}")
    DRIVE.check("Named away.md" in kept, f"the note named offline is not on the account: {sorted(kept)}")
    everything = str(kept)
    wanted = [*mine.values(), *(words for name, words in theirs.items() if name != "Day 7.md"), "nobody has seen this"]
    for words in wanted:
        DRIVE.check(everything.count(words) == 1, f"{words!r} is there {everything.count(words)} times")
    DRIVE.check(COPY not in everything, f"a copy was made beside a note: {sorted(kept)}")
    DRIVE.check(not away.locator('[aria-label="Waiting for you"]').count(), "an answered note still waits")


@DRIVE.part(bare=True)
def words_not_here_yet(browser) -> None:
    [token] = WORKER.people("Fay")
    names = [f"Note {at:02d}.md" for at in range(1, 61)]
    WORKER.space(token, "Many", {name: f"# {name}\n" for name in names})
    small = {"viewport": {"width": 1100, "height": 560}}
    desk, laptop = (WORKER.at(browser, token, "Many", **small) for _ in range(2))
    for page in (desk, laptop):
        DRIVE.wait_for(page, "window.ordenApp.workspace.notes.length === 60", "all sixty notes listed")
    DRIVE.check(desk.evaluate(AWAY, "/Many/Note 35.md"), "the words of a note nobody asked for are already here")
    row = desk.locator('.row[data-path="/Many/Note 35.md"]')
    desk.locator("[role=tree] .row").first.hover()
    for _ in range(40):
        if row.count():
            break
        desk.mouse.wheel(0, 200)
        DRIVE.settled(desk)
    row.click()
    WORKER.reads(desk, "# Note 35.md")
    listed_now = desk.evaluate("() => window.ordenApp.workspace.notes.length")
    DRIVE.check(listed_now == 60, "opening a note took others off the list")
    WORKER.does(laptop, "await ws.remove(at('Note 36.md'), false)")
    listed(desk, "/Many/Note 36.md", there=False)
    for page in (desk, laptop):
        left = page.evaluate("() => window.ordenApp.workspace.notes.map((one) => one.name).sort()")
        DRIVE.check(left == [one for one in names if one != "Note 36.md"], f"deleting one note left {len(left)} of 60")


@DRIVE.part(bare=True)
def changed_under_an_offline_writer(browser) -> None:
    owner, member = WORKER.people("Gus", "Hana")
    names = ["renamed.md", "deleted.md", "moved.md"]
    space, _ = WORKER.space(owner, "Shared", {name: f"# {name}\n\nthe start\n" for name in names})
    WORKER.member(owner, space, member)
    away, other = WORKER.at(browser, owner, "Shared"), WORKER.at(browser, member, "Shared")
    WORKER.agreed(owner, space, away, other)
    offline(away)
    for name in names:
        away.evaluate(CLOSED, [f"/Shared/{name}", "the start", f"the start, and offline words in {name}"])
    WORKER.does(other, "await ws.rename(at('renamed.md'), 'new name.md'); await ws.remove(at('deleted.md'), false)")
    WORKER.does(other, "await ws.noteFrom('# done\\n', at('Done')); await ws.moveMany([at('moved.md')], at('Done'))")
    WORKER.until(other, lambda: "Done/moved.md" in WORKER.held(owner, space), "the member's changes on the account")
    away.context.set_offline(False)
    kept = WORKER.agreed(owner, space, away, other)
    for name in names:
        times = str(kept).count(f"offline words in {name}")
        DRIVE.check(times == 1, f"the offline words of {name} are there {times} times: {kept}")
    DRIVE.check("new name.md" in kept and "Done/moved.md" in kept, f"the rename or the move is lost: {sorted(kept)}")


def pad(page) -> None:
    if not page.locator(PAD_TAB).is_visible():
        page.locator('header [data-side-toggle="right"]').click()
    if page.locator(PAD_TAB).get_attribute("aria-selected") != "true":
        page.locator(PAD_TAB).click()
    page.locator(PAD).wait_for()


def jots(page, words: str, top: bool = False) -> None:
    page.locator(PAD).click()
    page.keyboard.press("Control+Home" if top else "Control+End")
    page.keyboard.type(words)


def pad_reads(page, *wanted: str) -> None:
    def came() -> bool:
        page.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
        words = page.locator(PAD).inner_text()
        return all(words.count(one) == 1 for one in wanted)

    WORKER.until(page, came, f"{wanted} in the scratchpad, each once")


def pads_live(desk, laptop) -> None:
    asked: list[str] = []
    for page in (desk, laptop):
        page.on("request", lambda one: asked.append(one.url) if one.url.endswith("/v2/pad") else None)
    for writer, reader, words in ((desk, laptop, "live from the desk"), (laptop, desk, "live from the laptop")):
        jots(writer, f" {words}")
        reads = f"document.querySelector('{PAD}').innerText.includes({json.dumps(words)})"
        DRIVE.wait_for(reader, reads, f"{words}, with nothing done on the other device", 10)
    desk.wait_for_timeout(2000)
    asked.clear()
    desk.wait_for_timeout(4000)
    DRIVE.check(len(asked) <= 2, f"two scratchpads at rest go on asking the account: {len(asked)} times in 4 s")


@DRIVE.part(bare=True)
def scratchpad(browser) -> None:
    desk, laptop = (WORKER.page(browser, **kit.DESK) for _ in range(2))
    for page, words in ((desk, "jotted at the desk"), (laptop, "jotted on the laptop")):
        [token] = WORKER.people("Ida")
        pad(page)
        jots(page, words)
        page.evaluate("async () => { await window.ordenApp.workspace.writesSettled() }")
        page.wait_for_timeout(1200)
        page.evaluate(f"() => localStorage.setItem('orden:session', {json.dumps(token)})")
        page.reload()
        DRIVE.wait_for(page, "window.ordenApp?.account.signedIn", "the account")
        pad(page)
    for page in (desk, laptop):
        pad_reads(page, "jotted at the desk", "jotted on the laptop")
    pads_live(desk, laptop)
    offline(desk)
    jots(desk, " offline words")
    jots(laptop, "online words ", top=True)
    desk.wait_for_timeout(1500)
    DRIVE.check("offline words" not in laptop.locator(PAD).inner_text(), "offline words crossed without a network")
    desk.context.set_offline(False)
    everything = ("jotted at the desk", "jotted on the laptop", "offline words", "online words")
    for page in (desk, laptop):
        pad_reads(page, *everything)
    desk.reload()
    DRIVE.ready(desk)
    pad(desk)
    pad_reads(desk, *everything)


raise SystemExit(DRIVE.play("two devices of one account end with the same notes", start=WORKER.start, args=AWAKE))
