import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
BOARD = {
    "nodes": [
        {"id": "a", "type": "text", "text": "A card on the board", "x": 0, "y": 0, "width": 260, "height": 120},
        {"id": "b", "type": "text", "text": "Another card", "x": 340, "y": 60, "width": 220, "height": 100},
    ],
    "edges": [{"id": "e", "fromNode": "a", "toNode": "b"}],
}
SEED = """
async (board) => {
  const ws = window.ordenApp.workspace
  const rest = () => new Promise((go) => setTimeout(go, 500))
  const body = Array.from({ length: 30 }, (_, i) => `Line ${i} of the trip, with **some** words.`).join('\\n\\n')
  ws.openBlank('Trip', `# Trip\\n\\n${body}`)
  await rest()
  ws.openBlank('Empty', '')
  await rest()
  ws.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'previews' }), 'Shell', null, true)
  await rest()
  ws.openSettings()
  await rest()
  ws.activate(ws.openChat())
  await rest()
  const web = ws.openPage('https://example.com/')
  if (web) ws.activate(web)
  await rest()
  const canvas = ws.openUnsaved('canvas', board, 'Board')
  await rest()
  ws.activate(canvas.id)
  await rest()
  return ws.tabs.map((tab) => ({ id: tab.id, kind: tab.kind, shown: tab.shown }))
}
"""
SAMPLE = """
() => {
  const frames = []
  let opened = null
  let alts = 0
  const keyed = (event) => {
    if (event.key !== 'Alt') return
    alts += 1
    if (alts === 2) opened = performance.now()
  }
  addEventListener('keyup', keyed, true)
  const stateOf = (face) => {
    if (!face) return 'none'
    if (face.querySelector(':scope > .mark')) return 'mark'
    const drawn = face.querySelector('.read, .picture > svg, .screen, img.shot.is-drawn, .kept > *')
    if (!drawn) return face.childElementCount ? 'other' : 'empty'
    const box = face.getBoundingClientRect()
    const inside = drawn.getBoundingClientRect()
    const seen = inside.right > box.left && inside.left < box.right && inside.bottom > box.top && inside.top < box.bottom
    return seen && (face.textContent.trim() || face.querySelector('img, svg, canvas')) ? 'preview' : 'blank'
  }
  let going = true
  const look = (at) => {
    if (!going) return
    if (opened !== null) {
      const seen = {}
      for (const one of document.querySelectorAll('.canvas .window')) seen[one.getAttribute('aria-label')] = stateOf(one.querySelector('.face'))
      frames.push({ at: at - opened, seen })
    }
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
  window.__previews = {
    stop: () => {
      going = false
      removeEventListener('keyup', keyed, true)
      return frames
    },
  }
}
"""
FRONTS = "() => window.ordenApp.workspace.panes.all.map((one) => one.activeTabId)"
SHOWN = "!!document.querySelector('.canvas .window') && document.documentElement.dataset.overview !== undefined"
GONE = "!document.querySelector('.canvas .window')"
def opened(page: Page, tabs: list[dict], label: str) -> dict[str, str]:
    fronts = set(page.evaluate(FRONTS))
    page.evaluate(SAMPLE)
    page.keyboard.press("Alt")
    page.keyboard.press("Alt")
    wait_for(page, SHOWN, "the overview")
    page.wait_for_timeout(4000)
    frames = page.evaluate("() => window.__previews.stop()")
    behind = [tab["shown"] for tab in tabs if tab["id"] not in fronts and tab["kind"] != "web"]
    first = next((frame["at"] for frame in frames if any(frame["seen"].get(name) == "preview" for name in behind)), None)
    every = next((frame["at"] for frame in frames if all(frame["seen"].get(name) == "preview" for name in behind)), None)
    say(
        f"[{label}] {len(frames)} frames; first preview behind the front at "
        f"{'never' if first is None else f'{first:.0f} ms'}, every one at {'never' if every is None else f'{every:.0f} ms'}"
    )
    last = frames[-1]["seen"] if frames else {}
    say(f"[{label}] at rest: {json.dumps(last)}")
    shot(page, f"overview-previews-{label}")
    page.keyboard.press("Escape")
    wait_for(page, GONE, "the overview gone")
    page.wait_for_timeout(800)
    return last
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1600, "height": 960})
    DRIVE.open(page)
    tabs = page.evaluate(SEED, json.dumps(BOARD))
    DRIVE.settled(page)
    say("tabs: " + ", ".join(f"{tab['kind']} {tab['shown']!r}" for tab in tabs))
    opened(page, tabs, "first")
    last = opened(page, tabs, "again")
    for tab in tabs:
        state = last.get(tab["shown"], "none")
        if tab["kind"] == "web":
            say(f"web {tab['shown']!r}: {state} (a page's picture needs the desktop app's CEF)")
        elif state in ("mark", "blank"):
            wrong(f"the {tab['kind']} window {tab['shown']!r} shows {'only its mark' if state == 'mark' else 'a blank picture'}, no preview")
        elif state == "none":
            wrong(f"the {tab['kind']} tab {tab['shown']!r} has no window")
    page.close()
raise SystemExit(DRIVE.run(drive, "every kind of tab shows a preview in the overview at once"))
