import json
import sys
import time
from typing import Any
from playwright.sync_api import Browser, Page
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say = DRIVE.say
ORIGIN = harness.worker_origin()
EMAIL = "closed-writes@example.com"
SPACE = "Closed writes"
NOTES = 12
ONLINE = 4
BOTH = 8
PATIENCE = 90
COPY = "(from another device"
wrong: list[str] = []
WRITE = """async ([name, marker]) => {
  const ws = window.ordenApp.workspace
  for (const tab of [...ws.tabs]) ws.close(tab.id)
  await ws.loadTree()
  const note = ws.notes.find((one) => one.name === name)
  if (!note || ws.documentAt(note.path)) return 'open'
  const text = (await ws.noteText(note.path)) ?? ''
  if (!text.includes('\\nanchor')) return 'unread'
  await ws.writeNoteText(note.path, text, text.replace('\\nanchor', `\\n${marker}\\nanchor`))
  return ((await ws.noteText(note.path)) ?? '').includes(marker) ? 'done' : 'refused'
}"""
HERE = """async () => {
  const ws = window.ordenApp.workspace
  await ws.writesSettled()
  await ws.loadTree()
  const out = {}
  for (const note of ws.notes) out[note.name] = (await ws.noteText(note.path)) ?? ''
  return out
}"""
def failed(words: str) -> None:
    wrong.append(words)
    print(f"  WRONG: {words}", flush=True)
class Worker(harness.Worker):
    def __init__(self) -> None:
        super().__init__(DRIVE)
def wait_for(page: Page, script: str, what: str, patience: int = PATIENCE) -> Any:
    until = time.monotonic() + patience
    while time.monotonic() < until:
        answer = page.evaluate(script)
        if answer:
            return answer
        page.wait_for_timeout(200)
    raise SystemExit(f"gave up waiting for {what}")
def name(index: int) -> str:
    return f"Closed {index:02d}.md"
def there(worker: Worker, token: str, space: str) -> dict[str, str]:
    found: dict[str, str] = {}
    since = 0
    while True:
        said = worker.request(f"/v1/spaces/{space}/changes?since={since}", token=token)
        for one in said["notes"]:
            found = {path: at for path, at in found.items() if at != one["id"]}
            if not one["deleted"]:
                found[one["path"]] = one["id"]
        since = said["cursor"]
        if not said["more"]:
            break
    return {path: worker.request(f"/v1/notes/{at}", token=token).get("content", "") for path, at in found.items()}
def there_ids(worker: Worker, token: str, space: str) -> dict[str, str]:
    said = worker.request(f"/v1/spaces/{space}/changes?since=0", token=token)
    return {one["id"]: one["path"] for one in said["notes"] if not one["deleted"]}
def settled(page: Page, worker: Worker, token: str, space: str) -> tuple[dict[str, str], dict[str, str]]:
    until = time.monotonic() + PATIENCE
    last: tuple[dict[str, str], dict[str, str]] | None = None
    while True:
        page.evaluate("() => window.ordenApp.sync.nudge()")
        page.wait_for_timeout(3000)
        wait_for(page, "() => window.ordenApp.sync.status !== 'syncing'", "the pass to end")
        both = (page.evaluate(HERE), there(worker, token, space))
        if (both[0] == both[1] and both == last) or time.monotonic() > until:
            return both
        last = both
def signed_in(browser: Browser, token: str) -> Page:
    context = browser.new_context(viewport={"width": 1100, "height": 700})
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
    page = context.new_page()
    page.set_default_timeout(30000)
    page.on("pageerror", lambda error: say(f"page error: {error}"))
    page.goto(ORIGIN, wait_until="domcontentloaded")
    wait_for(page, "() => !!window.ordenApp?.account.user", "the account")
    return page
def main() -> int:
    worker = Worker()
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account(EMAIL)
        worker.sql(f"update users set sync_version = 2 where email = '{EMAIL}'")
        page = signed_in(browser, token)
        if page.evaluate("() => window.ordenApp.sync.version") != 2:
            failed("the app started on sync v1 for an account on v2")
        wait_for(page, "() => !!window.ordenApp.workspace.activeSpace", "a space")
        page.evaluate(
            "async (name) => { const ws = window.ordenApp.workspace; await ws.addSpace(name);"
            " await ws.selectSpace(ws.spaces.find((one) => one.name === name).id) }",
            SPACE,
        )
        space = wait_for(
            page,
            "() => window.ordenApp.sync.remoteIdFor(window.ordenApp.workspace.activeSpace.root)",
            "the space to reach the account",
        )
        for index in range(NOTES):
            body = {"path": name(index), "content": f"# Closed {index}\n\nanchor\n"}
            if not worker.request(f"/v1/spaces/{space}/notes", token=token, body=body).get("note"):
                failed(f"{name(index)} could not be made on the account")
        wait_for(
            page,
            f"async () => {{ const here = await ({HERE})(); return Object.values(here)"
            f".filter((text) => text.includes('anchor')).length >= {NOTES} }}",
            f"all {NOTES} notes to arrive",
        )
        typed: dict[str, str] = {}
        def write(index: int, marker: str) -> None:
            said = page.evaluate(WRITE, [name(index), marker])
            if said != "done":
                failed(f"{name(index)}: the closed note was not written ({said})")
            typed[marker] = name(index)
        for index in range(ONLINE):
            write(index, f"mk{index}online")
        DRIVE.preload(page, harness.WORKER_DIST)
        page.context.set_offline(True)
        say(f"offline: writing into {NOTES - ONLINE} closed notes, {NOTES - BOTH} of them edited on the account too")
        for index in range(ONLINE, NOTES):
            write(index, f"mk{index}away")
            if index >= BOTH:
                note = next(at for at, one in there_ids(worker, token, space).items() if one == name(index))
                held = worker.request(f"/v1/notes/{note}", token=token)
                marker = f"mk{index}there"
                body = {"content": held["content"] + f"{marker}\n", "baseVersion": held["note"]["version"]}
                worker.request(f"/v1/notes/{note}", token=token, body=body, method="PUT")
                typed[marker] = name(index)
        page.wait_for_timeout(2000)
        page.context.set_offline(False)
        began = time.monotonic()
        here, account = settled(page, worker, token, space)
        say(f"settled {time.monotonic() - began:.1f}s after the network came back")
        held = page.evaluate("() => (window.ordenApp.sync.engine?.heldNotes ?? []).map((one) => one.name)")
        if held:
            failed(f"held for a question: {held}")
        for where, notes in (("the app", here), ("the account", account)):
            copies = [one for one in notes if COPY in one]
            if copies:
                failed(f"{where} has copies beside notes: {copies}")
            for marker, note in typed.items():
                count = sum(text.count(marker) for text in notes.values())
                if count != 1:
                    failed(f"{marker}, written into {note}, is {count} times in {where}")
        for note in sorted({*here, *account}):
            if here.get(note) != account.get(note):
                failed(f"{note} differs: {here.get(note)!r} here, {account.get(note)!r} on the account")
    if wrong:
        print(f"\n{len(wrong)} thing(s) wrong:", flush=True)
        for one in wrong:
            print(f"  - {one}", flush=True)
        return 1
    print("\nevery write into a closed note reached the account once, online and after the network came back", flush=True)
    return 0
sys.exit(main())
