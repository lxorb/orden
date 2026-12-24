from __future__ import annotations
import argparse
import json
import pathlib
import sys
from typing import Any
from native_app import Driven, press, run

SPACE = "Protect probe"
NOTE = "Diary.md"
PASSWORD = "tulip ladder"
WORDS = "the secret words"
MORE = "[data-note-head] button[aria-label=More]"
ROW = "[role=menuitem]"
SCREEN = ".orden-screen button"
TYPED = "!!document.querySelector('.orden-screen input[type=password]')"
SUBMIT = ".locked button[type=submit]"
PAGE = b"<!doctype html><title>a page</title><p>a page beside the note"
FIND = """
(async () => {
  const ws = orden.workspace
  const space = ws.spaces.find((one) => one.name === %(space)s)
  if (!space || !(await orden.working(space.root))) return null
  if (ws.activeSpace?.root !== space.root) await ws.showSpace(space.id)
  await ws.loadTree()
  const note = ws.notes.find((one) => one.name === %(note)s)
  if (!note) return null
  await ws.openEntry(note.path, { activate: true })
  if (ws.panel !== 'tree') ws.showPanel('tree')
  window.__seen = []
  addEventListener('unhandledrejection', (event) => window.__seen.push(String(event.reason)))
  addEventListener('error', (event) => {
    if (!String(event.message).includes('ResizeObserver loop')) window.__seen.push(String(event.message))
  })
  return { root: space.root, path: note.path }
})()
"""
DEVICE = """
(async () => {
  const ask = window.__TAURI_INTERNALS__.invoke
  const can = await ask('owner_can').catch((error) => 'error: ' + String(error))
  const began = Date.now()
  const said = await Promise.race([
    ask('owner_check', { reason: 'The protect drive' }).then(
      (yes) => 'answered ' + String(yes),
      (error) => 'refused: ' + String(error),
    ),
    new Promise((done) => setTimeout(() => done('no answer'), 130000)),
  ])
  return { can, said, seconds: (Date.now() - began) / 1000 }
})()
"""
TYPE = """
(() => {
  const fields = [...document.querySelectorAll(%(where)s)]
  if (fields.length < %(count)s) return false
  for (const field of fields.slice(0, %(count)s)) {
    field.value = %(words)s
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return true
})()
"""
TROUBLE = "(() => document.querySelector('.track.failed .said')?.textContent ?? '')()"
def walk(app: Driven, args: argparse.Namespace) -> None:
    if sys.platform != "win32":
        raise SystemExit("this drive is Windows only")
    args.out.mkdir(parents=True, exist_ok=True)
    note = pathlib.Path(app.env["ORDEN_SPACES_DIR"]) / SPACE / NOTE
    note.parent.mkdir()
    note.write_text(f"# Diary\n\n{WORDS}\n", encoding="utf-8")
    app.output, app.gentle = open(args.out / "app.log", "wb"), True
    app.start()
    def step(code: str, what: str, seconds: float = 30) -> Any:
        said = app.until(code, seconds)
        if said in (None, False) or (isinstance(said, dict) and "error" in said):
            raise SystemExit(f"{what}: {said}; the trouble line: {app.eval(TROUBLE)}; errors on the page: {app.eval('window.__seen')}")
        print(f"{what}: {json.dumps(said)}", flush=True)
        return said
    find = FIND % {"space": json.dumps(SPACE), "note": json.dumps(NOTE)}
    where = step(find, "the note", 60)
    app.opened(app.site(PAGE).url)
    step("orden.pages.each().some(([, page]) => page.live)", "a web page in the window beside the app's own webview", 60)
    app.eval(find, 60)
    device = app.eval(DEVICE, 140)
    print(f"the device: {json.dumps(device)}", flush=True)
    said = str(device.get("said", "")) if isinstance(device, dict) else ""
    if said == "no answer":
        app.wrong.append(f"Windows Hello was asked and never answered: {device}")
    elif said.startswith("refused:") and not said.startswith("refused: Windows Hello"):
        app.wrong.append(f"Windows Hello was never asked, the call was refused: {device}")
    press(app, MORE, f"!!document.querySelector('{ROW}')", 30)
    press(app, ROW, f"!!document.querySelector('{SCREEN}')", 30, "Protect")
    if app.until(TYPED, 2) is not True:
        press(app, SCREEN, TYPED, words="Password")
        print("chose the password over the device", flush=True)
    step(
        TYPE % {"where": json.dumps(".orden-screen input[type=password]"), "count": 2, "words": json.dumps(PASSWORD)},
        "the new password typed",
    )
    press(
        app,
        ".orden-screen button[type=submit]",
        f"orden.workspace.protection.own({json.dumps(where['root'])}, {json.dumps(where['path'])})?.way === 'password'",
        60,
        "Protect",
    )
    step(
        f"!!document.querySelector(`.row[data-path=\"${{CSS.escape({json.dumps(where['path'])})}}\"] [aria-label=\"Protected\"]`)",
        "the row's lock mark",
    )
    press(app, MORE, f"!!document.querySelector('{ROW}')")
    press(app, ROW, "!!document.querySelector('.locked input[type=password]')", 30, "Lock with password")
    if WORDS in str(app.eval("document.querySelector('.pane')?.innerText ?? ''")):
        app.wrong.append("the lock screen shows the note's words")
    step(TYPE % {"where": json.dumps(".locked input[type=password]"), "count": 1, "words": json.dumps("wrong")}, "a wrong password typed")
    press(app, SUBMIT, "!!document.querySelector('.locked [role=alert]')", 60)
    step(TYPE % {"where": json.dumps(".locked input[type=password]"), "count": 1, "words": json.dumps(PASSWORD)}, "the password typed")
    press(app, SUBMIT, "!document.querySelector('.locked') && !!document.querySelector('.cm-content')", 60)
    trouble = app.eval(TROUBLE)
    if trouble:
        app.wrong.append(f"something was said to have failed: {trouble}")
    seen = app.eval("window.__seen")
    if seen:
        app.wrong.append(f"errors on the page: {seen}")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
