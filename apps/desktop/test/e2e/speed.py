import time
from collections.abc import Callable
from typing import Any
import harness
from harness import Drive
from kit import DESK

NEEDS = ("chromium",)
ALONE = True
BUDGET = 1200
DRIVE = Drive(__file__)
NOTES, LINES, STROKES, POINTS = 5000, 20000, 10000, 10
WS, ROOT = "window.ordenApp.workspace", "/Big"
SEED = r"""
async ({ notes, lines, strokes, points, space }) => {
  const db = await new Promise((go, no) => {
    const ask = indexedDB.open('orden')
    ask.onupgradeneeded = () => {
      for (const name of ['files', 'assets', 'stats']) ask.result.createObjectStore(name, { keyPath: 'path' })
      ask.result.createObjectStore('meta')
      ask.result.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true }).createIndex('notePath', 'notePath')
    }
    ask.onsuccess = () => go(ask.result)
    ask.onerror = () => no(ask.error)
  })
  const now = Date.now()
  const rows = []
  const add = (name, content) =>
    rows.push({ path: `${space}/${name}`, content, created: now - rows.length * 1000, modified: now - rows.length * 500 })
  const digits = (at) => String(at).padStart(4, '0')
  const folders = ['Field notes', 'Reading', 'Work', 'Work/Q3', 'Archive']
  const tags = ['#wind', '#ink', '#paper', '#kestrel', '#plan']
  const filler = Array.from({ length: 24 }, (_, part) =>
    `## What went in, ${part}\n\nThe wind was steady all week, and the ink took its time. What the pen leaves\nbehind on paper is the only part of this anybody reads twice.\n`).join('\n')
  for (let at = 0; at < notes; at++) {
    add(`${at % 4 === 0 ? '' : `${folders[at % folders.length]}/`}note-${digits(at)}.md`, [
      '---', 'icon: rocket', 'aliases:', `  - note ${at} elsewhere`, '---', '', `# Note ${at}`, '',
      `${tags[at % tags.length]} and a line about the wind, filed under marker-${digits(at)}.`, '',
      `See [[note-${digits((at + 7) % notes)}]] and [the plan](Work/Q3/plan.md).`,
      at % 5 === 0 ? 'Filed under [[hub]].' : '', '', '- [ ] Pressure on the pen', '- [x] Slides out of a note', '', filler,
    ].join('\n'))
  }
  add('.keep', '')
  add('first.md', '# First\n\nA short note, opened at launch.\n')
  add('second.md', '# Second\n\nThe other tab.\n')
  add('hub.md', '# Hub\n\nThe note everything is filed under.\n')
  if (lines) {
    const long = ['# The long one', '']
    for (let line = 0; long.length < lines; line++) {
      if (line % 40 === 0) long.push(`## Part ${line / 40}`, '')
      if (line % 17 === 0) long.push(`- [ ] Something at line ${line} #plan`)
      else if (line % 11 === 0) long.push(`See [[note-${digits(line % 1000)}]] on this.`)
      else long.push(line % 7 === 0 ? '' : `Line ${line}: the wind was steady and the ink took its time on the page.`)
    }
    add('long.md', long.join('\n'))
  }
  if (strokes) {
    const ink = Array.from({ length: strokes }, (_, at) => ({
      id: `s${at}`, tool: 'pen', color: 'ink', size: 3,
      points: Array.from({ length: points }, (_, step) => [
        at % 100 * 120 + 40 + step * 8, Math.floor(at / 100) * 120 + 40 + Math.round(Math.sin(step) * 200) / 10, 0.5, 0, 0, step * 12,
      ]).flat(),
    }))
    const nodes = Array.from({ length: 20 }, (_, at) =>
      ({ id: `n${at}`, type: 'text', x: at % 5 * 400, y: Math.floor(at / 5) * 300, width: 260, height: 120, text: `Card ${at}` }))
    add('plane.canvas', JSON.stringify({ nodes, edges: [], orden: { version: 1, ink } }))
  }
  for (let from = 0; from < rows.length; from += 200) {
    await new Promise((go, no) => {
      const change = db.transaction(['files', 'stats'], 'readwrite')
      change.oncomplete = () => go()
      change.onerror = () => no(change.error)
      for (const row of rows.slice(from, from + 200)) {
        change.objectStore('files').put(row)
        const { path, modified, created, content } = row
        change.objectStore('stats').put({ path, modified, created, size: content.length })
      }
    })
  }
  db.close()
  return { rows: rows.length, stores: ['files', 'stats'] }
}
"""
LONG = """
window.__long = [0]
new PerformanceObserver((list) => { for (const one of list.getEntries()) window.__long.push(Math.round(one.duration)) }).observe({ entryTypes: ['longtask'] })
"""
def timed(page: Any, what: str, act: Callable[[], object], seen: str, most: float) -> None:
    began = time.monotonic()
    act()
    DRIVE.wait_for(page, seen, what, 120)
    DRIVE.settled(page)
    took = time.monotonic() - began
    DRIVE.say(f"{what}: {took * 1000:.0f} ms")
    DRIVE.check(took <= most, f"{what} took {took:.1f} s, more than {most:.0f}")
def held(page: Any, what: str, act: Callable[[], object], most: int = 1500) -> None:
    page.evaluate("() => { window.__long = [0] }")
    act()
    DRIVE.settled(page)
    longest = page.evaluate("() => Math.max(...window.__long)")
    DRIVE.say(f"{what}: the longest task was {longest} ms")
    DRIVE.check(longest <= most, f"{what} held the window for {longest} ms")
def opens(page: Any, name: str) -> Callable[[], object]:
    return lambda: page.evaluate(
        "(path) => { void window.ordenApp.workspace.openEntry(path, { activate: true }) }", f"{ROOT}/{name}"
    )
def notes(page: Any) -> None:
    timed(
        page, "a note of 20,000 lines opened", opens(page, "long.md"), "window.orden?.state.doc.lines > 19000", 8
    )
    page.locator(".cm-content:visible").first.click()
    page.keyboard.press("Control+End")
    held(page, "typing at its end", lambda: page.keyboard.type("twelve words"), 400)
    timed(
        page, "it shown for reading", lambda: page.evaluate(f"() => {WS}.toggleReading()"), "document.querySelector('.read #write')?.childElementCount", 12
    )
    page.evaluate(f"() => {WS}.toggleReading()")
    timed(
        page, "another note", opens(page, "first.md"), "window.orden?.state.doc.toString().includes('A short note')", 3
    )
    timed(
        page, "the palette", lambda: page.keyboard.press("Control+o"), "document.querySelector('.palette [role=option]')", 3
    )
    page.keyboard.press("Escape")
def finding(page: Any) -> None:
    timed(
        page, "what 1,000 notes link from", lambda: (opens(page, "hub.md")(), page.evaluate(f"() => {WS}.showPanel('links')")), "document.querySelector('.hit')", 8
    )
    page.evaluate(f"() => {WS}.showPanel('search')")
    DRIVE.wait_for(
        page, "/warm=1/.test(document.querySelector('[data-search]')?.dataset.search ?? '')", "the search to be warm", 180
    )
    for words, some in (("marker-4242", True), ("zzqqxxnothing", False), ("tag:kestrel", True), ("task:pressure", True)):
        found = f"!window.ordenApp.search.running && (window.ordenApp.search.hits.length > 0) === {str(some).lower()}"
        timed(page, f"a search for {words}", lambda words=words: page.evaluate("(words) => window.ordenApp.search.ask(words)", words), found, 5)  # type: ignore[misc]
    page.evaluate(f"() => {WS}.showPanel('tree')")
def surfaces(page: Any) -> None:
    def middle(selector: str) -> tuple[float, float]:
        box = page.locator(f"{selector}:visible").first.bounding_box()
        return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    def dragged(at: tuple[float, float], button: str) -> None:
        page.mouse.move(*at)
        page.mouse.down(button=button)
        page.mouse.move(at[0] - 240, at[1] - 120, steps=40)
        page.mouse.up(button=button)
    timed(
        page, "a graph of 5,000 notes", lambda: page.evaluate(f"() => {WS}.openGraph()"), "document.querySelector('.graph canvas')", 15
    )
    held(page, "panning the graph", lambda: dragged(middle(".graph"), "left"))
    timed(
        page, "a canvas of 10,000 strokes", opens(page, "plane.canvas"), "document.querySelector('.canvas.orden-host')?.checkVisibility()", 15
    )
    held(page, "panning the canvas", lambda: dragged(middle(".canvas.orden-host"), "middle"))
    page.keyboard.press("d")
    held(page, "drawing on the canvas", lambda: dragged(middle(".canvas.orden-host"), "left"))
def drive(browser: Any) -> None:
    page = DRIVE.page(browser, **DESK)
    page.add_init_script(LONG)
    page.goto(f"{DRIVE.origin}{harness.SEED_PATH}", wait_until="domcontentloaded")
    page.evaluate(SEED, {"notes": NOTES, "lines": LINES, "strokes": STROKES, "points": POINTS, "space": ROOT})
    DRIVE.open(page, patience=120)
    page.evaluate(f"() => {WS}.showPanel('tree')")
    page.locator("aside .row").first.wait_for()
    listed = f"window.ordenApp?.workspace.activeSpace && {WS}.files.length && document.querySelector('aside .row')"
    timed(page, "a launch of 5,000 notes", lambda: page.reload(wait_until="commit"), listed, 15)
    indexed = "window.ordenApp && !window.ordenApp.links.scanning && window.ordenApp.links.rootOf()"
    DRIVE.wait_for(page, indexed, "the space to be read for its links", 180)
    for step in (notes, finding, surfaces):
        step(page)
if __name__ == "__main__":
    raise SystemExit(DRIVE.run(drive, "a big space answers in time"))
