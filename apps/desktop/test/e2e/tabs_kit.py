from __future__ import annotations
import json
from collections.abc import Sequence
from typing import Any
from harness import Drive, harmless, tab_press
from kit import put

WS = "window.ordenApp.workspace"
STRIPS = (
    "[...document.querySelectorAll('[data-strip]')].filter((one) => one.checkVisibility())"
    ".map((one) => [...one.querySelectorAll('.pick')].map((pick) => pick.getAttribute('aria-label')))"
)
OPEN = """
async (names) => {
  const ws = window.ordenApp.workspace
  for (const name of names) {
    const note = ws.files.find((one) => one.name.replace(/\\.md$/, '') === name)
    await ws.openEntry(note.path, { activate: true })
    ws.keep(ws.activeTabId)
  }
  for (const one of ws.tabs.filter((tab) => !names.includes(tab.shown))) ws.close(one.id)
}
"""
STILL = """
async () => {
  const moves = (one) =>
    one.playState === 'running' &&
    one.effect?.target?.closest?.('[data-strip]') &&
    one.effect.getComputedTiming().endTime !== Infinity
  const until = performance.now() + 10000
  while (performance.now() < until) {
    const moving = document.getAnimations().filter(moves)
    if (!moving.length) return
    await Promise.allSettled(moving.map((one) => one.finished))
  }
  throw new Error('the strip of tabs never stood still')
}
"""
def opened(drive: Drive, page: Any, *names: str) -> None:
    drive.seed(page, *(f"# {name}\n\nWords about {name}.\n" for name in names))
    page.evaluate(OPEN, list(names))
    tabs_are(drive, page, [list(names)], "the notes to open")
def tabs_are(drive: Drive, page: Any, wanted: Sequence[Sequence[str]], what: str) -> bool:
    said = json.dumps([list(one) for one in wanted], separators=(",", ":"), ensure_ascii=False)
    try:
        drive.wait_for(page, f"JSON.stringify({STRIPS}) === {json.dumps(said)}", what, 10)
    except SystemExit:
        drive.wrong(f"{what}: the strips show {page.evaluate(STRIPS)}, not {said}")
        return False
    return True
def front_is(drive: Drive, page: Any, name: str, what: str) -> bool:
    return drive.waited(page, f"{WS}.active?.shown === {json.dumps(name)}", f"{name} in front: {what}", 10)
def tab(name: str) -> str:
    return f'[data-strip] .pick[aria-label="{name}"]'
def still(page: Any) -> None:
    page.evaluate(STILL)
def spot(page: Any, name: str, strip: int = 0) -> tuple[float, float]:
    still(page)
    find = f"[...document.querySelectorAll('[data-strip]')][{strip}]?.querySelector('.pick[aria-label={json.dumps(name)}]')"
    return tab_press.tab_at(page.evaluate, find, name)
def middle(page: Any, selector: str) -> tuple[float, float]:
    one = page.locator(selector).first
    one.element_handle().wait_for_element_state("stable")
    box = one.bounding_box()
    if box is None:
        raise SystemExit(f"nothing on screen for {selector}")
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def carry(page: Any, start: tuple[float, float], end: tuple[float, float], drop: bool = True) -> None:
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(start[0] + 8, start[1] + 8, steps=4)
    page.mouse.move(*end, steps=14)
    page.mouse.move(end[0] + 1, end[1], steps=2)
    if drop:
        page.mouse.up()
def choose(page: Any, label: str) -> None:
    page.locator("[role=menu] [role^=menuitem]", has_text=label).first.click()
def tree(page: Any) -> None:
    page.evaluate("() => { const ws = window.ordenApp.workspace; if (ws.panel !== 'tree') ws.showPanel('tree') }")
    page.locator("aside .row[data-path]").first.wait_for()
def shut_all(page: Any) -> None:
    page.evaluate("() => { const ws = window.ordenApp.workspace; for (const one of [...ws.tabs]) ws.close(one.id) }")
def holds(drive: Drive, page: Any, words: str, what: str, patience: float = 20) -> None:
    drive.wait_for(page, f"{WS}.active?.note.latest.includes({json.dumps(words)})", what, patience)
def file(page: Any, name: str) -> str:
    return page.evaluate("(name) => window.ordenApp.workspace.noteText(`${window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')}/${name}`)", name) or ""  # type: ignore[no-any-return]
def write(page: Any, files: dict[str, str], space: str = "") -> None:
    page.evaluate(
        "async ([files, space]) => { const ws = window.ordenApp.workspace;"
        " const { root } = ws.spaces.find((one) => one.name === space) ?? ws.activeSpace;"
        " const tasks = await window.ordenApp.tasks();"
        " for (const [name, text] of Object.entries(files)) await tasks.writeFile(`${root.replace(/\\/+$/, '')}/${name}`, text);"
        " await ws.loadTree() }",
        [files, space],
    )
def asset(page: Any, name: str, data: bytes, kind: str) -> None:
    put(page, page.evaluate(f"() => {WS}.activeSpace.root.replace(/\\/+$/, '')") + f"/{name}", data, kind)
def beside(drive: Drive, page: Any, note: str = "") -> Any:
    other = page.context.new_page()
    other.on("pageerror", lambda error: None if harmless(error) else drive.wrong(f"a page error: {error}"))
    other.goto(drive.origin)
    drive.ready(other)
    if note:
        drive.wait_for(
            other, f"{WS}.files.some((one) => one.name === {json.dumps(note + '.md')})", f"{note} in the other window's list"
        )
        drive.open_note(other, note)
    return other
def put_in(page: Any, words: str) -> None:
    page.bring_to_front()
    page.locator(".cm-content:visible").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type(words)
def draft(drive: Drive, page: Any, words: str) -> None:
    page.bring_to_front()
    page.evaluate(f"() => {WS}.openBlank()")
    drive.wait_for(page, f"{WS}.active?.path === null", "a new note")
    put_in(page, words)
    drive.wait_for(page, f"{WS}.active.note.latest.includes({json.dumps(words)})", f"{words} typed")
def once(drive: Drive, page: Any, path: str, words: Sequence[str], patience: float = 20) -> None:
    good = f"{json.dumps(list(words))}.every((one) => text.split(one).length === 2)"
    try:
        drive.wait_for(
            page, f"async () => {{ const text = (await {WS}.noteText({json.dumps(path)})) ?? ''; return {good} }}", "the file", patience
        )
    except SystemExit:
        drive.wrong(
            f"{list(words)} are not in the file once each: {page.evaluate(f'(path) => {WS}.noteText(path)', path)!r}"
        )
