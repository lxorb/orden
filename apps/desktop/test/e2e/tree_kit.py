from __future__ import annotations
import json
import re
from collections.abc import Sequence
from typing import Any
from harness import Drive

FILES = """() => {
  const ws = window.ordenApp.workspace
  const from = ws.activeSpace.root.replace(/\\/$/, '').length + 1
  return ws.files.map((one) => one.path.slice(from)).sort()
}"""
WRITE = """async (files) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root.replace(/\\/$/, '')
  const { writeFile } = await window.ordenApp.tasks()
  for (const [path, text] of Object.entries(files)) await writeFile(`${root}/${path}`, text)
  await ws.loadTree()
}"""
LIST = """(folders) => {
  const ws = window.ordenApp.workspace
  if (ws.panel !== 'tree') ws.showPanel('tree')
  for (const one of folders) ws.device.expand(`${ws.activeSpace.root.replace(/\\/$/, '')}/${one}`)
}"""
STILL = "!document.getAnimations().some((one) => one.effect.getComputedTiming().iterations !== Infinity)"
SWITCHER = '[data-space-drop="switcher"]'
SPACES = "[data-spaces-open][role=menu]"
SHEET = ".sheet[role=dialog]"
def unfold(page: Any, *folders: str) -> None:
    page.evaluate(LIST, list(folders))
def write(page: Any, files: dict[str, str], *folders: str) -> None:
    page.evaluate(WRITE, files)
    unfold(page, *folders)
def files(page: Any) -> list[str]:
    return list(page.evaluate(FILES))
def holds(drive: Drive, page: Any, want: Sequence[str], what: str) -> None:
    said = json.dumps(json.dumps(sorted(want), separators=(",", ":"), ensure_ascii=False))
    if not drive.waited(page, f"JSON.stringify(({FILES})()) === {said}", what):
        drive.wrong(f"{what}: the space holds {files(page)}")
def row(page: Any, at: str) -> Any:
    return page.locator(f"aside .row[data-path$='/{at}']").first
def choose(page: Any, label: str) -> None:
    page.locator(".menu [role=menuitem]").filter(has_text=re.compile(rf"^\s*{re.escape(label)}\s*$")).first.click()
def menu(page: Any, at: str, label: str) -> None:
    row(page, at).click(button="right")
    choose(page, label)
def lift(page: Any, source: Any) -> None:
    source.hover()
    box = source.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.down()
    page.mouse.move(x + 6, y + 3, steps=3)
def over(page: Any, target: Any, at: float = 0.5) -> None:
    box = target.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] * at, steps=8)
def drag(page: Any, source: Any, target: Any, at: float = 0.5) -> None:
    lift(page, source)
    over(page, target, at)
    page.mouse.up()
def spaces(page: Any) -> list[str]:
    if not page.locator(SPACES).count():
        unfold(page)
        page.locator("aside button.name").first.click()
    page.locator(f"{SPACES} .orden-row-line").first.wait_for()
    return list(page.locator(f"{SPACES} .orden-row-line .orden-row-label").all_inner_texts())
def about(page: Any, name: str) -> None:
    spaces(page)
    line = page.locator(f"{SPACES} .orden-row-line").filter(has_text=name)
    line.hover()
    line.get_by_role("menuitem", name="More", exact=True).click()
def go(drive: Drive, page: Any, name: str) -> None:
    spaces(page)
    page.locator(f"{SPACES} .orden-row-line .orden-row").filter(has_text=name).click()
    drive.wait_for(page, f"window.ordenApp.workspace.activeSpace?.name === {json.dumps(name)}", f"the space {name}")
    page.locator(SPACES).wait_for(state="detached")
