import contextlib
import json
import time

import harness
import kit
from editor_kit import Note
from harness import Drive
from playwright.sync_api import Error

DRIVE = Drive(__file__, served=False)
WORKER = harness.Worker(DRIVE)
check, wait_for = DRIVE.check, DRIVE.wait_for
HERE = """async () => {
  const ws = window.ordenApp.workspace
  await ws.loadTree()
  const base = ws.activeSpace.root.replace(/\\/+$/, '') + '/'
  const out = {}
  for (const note of ws.notes) out[note.path.slice(base.length)] = (await ws.noteText(note.path)) ?? ''
  return out
}"""
DO = """async (script) => {
  const ws = window.ordenApp.workspace
  await ws.loadTree()
  const at = (path) => ws.activeSpace.root.replace(/\\/+$/, '') + '/' + path
  await new Function('ws', 'at', `return (async () => { ${script} })()`)(ws, at)
  await ws.loadTree()
}"""
SHOWN = "[...document.querySelectorAll('%s')].filter((one) => one.complete && one.naturalWidth > 1 && one.src.startsWith('blob:')).length"
IN_NOTE = ".cm-content img.orden-image"
OWED = ".cm-content .orden-image-owed"


def started() -> None:
    WORKER.start()


def person(name: str) -> tuple[str, str]:
    email = f"{name}@example.com"
    token = WORKER.account(email)
    return token, WORKER.query(f"select id from users where email = '{email}'")[0]["id"]


def seeded(token: str, name: str, notes: list[str]) -> str:
    space = WORKER.request("/v1/spaces", token, {"name": name})["space"]["id"]
    for path in notes:
        stem = path.split("/")[-1][:-3]
        WORKER.request(f"/v1/spaces/{space}/notes", token, {"path": path, "content": f"words of {stem}\n"})
    return space


def device(browser, token: str, space: str, count: int):
    page = WORKER.page(browser, token, **kit.DESK)
    wait_for(page, f"window.ordenApp.workspace.spaces.some((one) => one.name === {json.dumps(space)})", f"the space {space}")
    page.evaluate("(name) => { const ws = window.ordenApp.workspace; return ws.selectSpace(ws.spaces.find((one) => one.name === name).id) }", space)
    wait_for(page, f"async () => Object.values(await ({HERE})()).filter((one) => one.includes('words of')).length === {count}", "every note")
    return page


def account(token: str, space: str) -> dict[str, str]:
    live = [one for one in WORKER.request(f"/v1/spaces/{space}/changes?since=0", token)["notes"] if not one.get("deleted")]
    return {one["path"]: WORKER.request(f"/v1/notes/{one['id']}", token)["content"] for one in live}


def agreed(token: str, space: str, *pages) -> dict[str, str]:
    until, last = time.monotonic() + 90, None
    while True:
        for page in pages:
            page.evaluate("() => window.ordenApp.sync.nudge()")
        pages[0].wait_for_timeout(1500)
        seen = [*(page.evaluate(HERE) for page in pages), account(token, space)]
        if seen == last and all(one == seen[0] for one in seen):
            return seen[0]
        if time.monotonic() > until:
            raise SystemExit(f"the devices and the account never agreed: {json.dumps(seen)[:3000]}")
        last = seen


def whole(held: dict[str, str], notes: list[str], when: str) -> None:
    check(sorted(held) == sorted(notes), f"{when}: every place holds {sorted(held)}, not {sorted(notes)}")
    for path, words in held.items():
        check(f"words of {path.split('/')[-1][:-3]}" in words, f"{when}: {path} says {words!r}")


@DRIVE.part(bare=True)
def undone_in_a_burst(browser) -> None:
    token, _ = person("burst")
    notes = [*(f"Big/n{at}.md" for at in range(12)), *(f"Big/Sub/s{at}.md" for at in range(3)), "keep.md"]
    space = seeded(token, "Burst", notes)
    a, b = (device(browser, token, "Burst", len(notes)) for _ in range(2))
    for when, script, left in (
        ("a folder deleted and undone at once", "const gone = ws.remove(at('Big'), true); await Promise.allSettled([gone, ws.undoFileAction(), ws.undoFileAction()])", notes),
        (
            "undone and done again in a burst",
            "await ws.remove(at('Big'), true); await Promise.allSettled([ws.undoFileAction(), ws.redoFileAction(), ws.undoFileAction()])",
            notes,
        ),
        ("a redo that comes last", "await ws.remove(at('Big'), true); await Promise.allSettled([ws.undoFileAction(), ws.redoFileAction()])", ["keep.md"]),
    ):
        a.evaluate(DO, script)
        whole(agreed(token, space, a, b), left, when)


@DRIVE.part(bare=True)
def undone_while_another_writes(browser) -> None:
    token, _ = person("mixed")
    notes = [*(f"n{at}.md" for at in range(8)), "Box/inside.md"]
    space = seeded(token, "Mixed", notes)
    a, b = (device(browser, token, "Mixed", len(notes)) for _ in range(2))
    agreed(token, space, a, b)
    DRIVE.open_note(b, "n5")
    b.locator(".cm-line", has_text="words of n5").click()
    b.keyboard.press("End")
    b.keyboard.type(" and of b")
    a.evaluate(
        DO,
        """await ws.rename(at('n1.md'), 'm1.md')
        await ws.move(at('n2.md'), at('Box'))
        const every = ['n0', 'n3', 'n4', 'n5', 'n6', 'n7'].map((one) => at(one + '.md'))
        const gone = ws.removeMany(every, true)
        await Promise.allSettled([gone, ws.undoFileAction(), ws.undoFileAction(), ws.undoFileAction()])""",
    )
    held = agreed(token, space, a, b)
    whole(held, notes, "a rename, a move and a delete undone while another device writes")
    check("words of n5 and of b" in held.get("n5.md", ""), f"the words of the other device are gone: {held.get('n5.md')!r}")


@DRIVE.part(bare=True)
def two_accounts_one_name(browser) -> None:
    (alice, alice_id), (bob, bob_id) = person("alice"), person("bob")
    seeded(alice, "Journal", ["alice day.md"])
    seeded(bob, "Journal", ["bob day.md"])
    page = device(browser, alice, "Journal", 1)
    DRIVE.open_note(page, "alice day")
    page.locator(".cm-line", has_text="words of").click()
    page.keyboard.press("End")
    page.keyboard.type(", and late ones")
    token = WORKER.session(bob_id)
    page.evaluate("() => window.ordenApp.account.signOut()")
    wait_for(page, "!window.ordenApp.account.signedIn", "alice to be signed out")
    seen = page.evaluate(
        """async (token) => {
          const who = await (await fetch('/v1/me', { headers: { authorization: `Bearer ${token}` } })).json()
          await window.ordenApp.account.arrive(token, who)
          window.ordenApp.account.settled()
          await new Promise(requestAnimationFrame)
          const { files, tabs } = window.ordenApp.workspace
          return [...files, ...tabs].map((one) => one.path).filter(Boolean)
        }""",
        token,
    )
    check(not any("alice" in path for path in seen), f"bob sees what alice left: {seen!r}")
    named = "window.ordenApp.workspace.spaces.map((one) => one.name)"
    wait_for(page, f"{named}.includes('Journal')", "bob's Journal")
    page.evaluate("() => { const ws = window.ordenApp.workspace; return ws.selectSpace(ws.spaces.find((one) => one.name === 'Journal').id) }")
    wait_for(page, f"async () => 'bob day.md' in await ({HERE})()", "bob's note")
    check(list(page.evaluate(HERE)) == ["bob day.md"], f"bob's Journal holds {list(page.evaluate(HERE))}")
    for name, whose, wanted in (("alice", WORKER.session(alice_id), ", and late ones"), ("bob", bob, "words of bob day")):
        spaces = {one["name"]: one["id"] for one in WORKER.request("/v1/spaces", whose)["spaces"]}
        check("Journal" in spaces and "Journal 2" not in spaces, f"{name}'s account names its spaces {list(spaces)}")
        held = account(whose, spaces["Journal"])
        check(list(held) == [f"{name} day.md"] and wanted in held[f"{name} day.md"], f"{name}'s account holds {held}")


@DRIVE.part(bare=True)
def a_picture_before_its_upload(browser) -> None:
    token, _ = person("pictures")
    page = WORKER.page(browser, token, service_workers="block", **kit.DESK)
    note = Note(DRIVE, page, "Here:\n\n§")
    held, failing = [], False

    def hold(route) -> None:
        if failing:
            route.fulfill(status=503, body="{}", content_type="application/json")
        else:
            held.append(route)

    for path in ("**/v1/blobs/**", "**/i/**"):
        page.route(path, hold)
    for at in (1, 2):
        page.locator(".cm-content").focus()
        note.paste(files=[("shot.png", "image/png", kit.png(200 * at, 120))])
        wait_for(page, f"{SHOWN % IN_NOTE} === {at}", f"picture {at} drawn while no upload has an answer", 15)
        note.keys("Control+End Enter Enter")
    wait_for(page, "async () => ((await window.ordenApp.workspace.noteText(window.ordenApp.workspace.active.path)) ?? '').split('![').length === 3", "both pictures in the kept note")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.open_note(page, "Page")
    DRIVE.waited(page, f"{SHOWN % IN_NOTE} === 2", "both pictures drawn after a restart before their upload", 20)
    failing = True
    for route in held:
        with contextlib.suppress(Error):
            route.fulfill(status=503, body="{}", content_type="application/json")
    page.locator(OWED).first.wait_for()
    check(not page.locator(".cm-content .orden-image-frame.is-broken").count(), "a picture whose upload fails is drawn as missing")
    page.unroute("**/v1/blobs/**")
    page.unroute("**/i/**")
    answered = """async () => {
      const names = [...window.orden.state.doc.toString().matchAll(/\\/i\\/[0-9a-f]{64}\\.png/g)].map((one) => one[0])
      const token = localStorage.getItem('orden:session')
      const said = await Promise.all(names.map((one) => fetch(one, { headers: { authorization: `Bearer ${token}` } })))
      return said.map((one) => one.status).join() === '200,200'
    }"""
    DRIVE.waited(page, answered, "the account to hold both pictures", 60)
    DRIVE.waited(page, f"!document.querySelector('{OWED}')", "the mark of a waiting upload to go", 20)


raise SystemExit(DRIVE.play("two devices, two accounts and a slow network keep every word and picture once", start=started))
