from typing import Any
from harness import Drive

DRIVE = Drive(__file__, dev=True)
CRATE = """
window.__said = []
window.__TAURI_OS_PLUGIN_INTERNALS__ = { platform: 'linux' }
window.__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
  transformCallback: () => 0,
  invoke: (command) => {
    window.__said.push(command)
    return Promise.resolve(command === 'keyboard_back')
  },
}
"""
START = """
async () => {
  await import('/src/lib/ui-controls/src/keyboard-home.ts')
  const { overlays } = await import('/src/lib/ui-kit/src/overlays.ts')
  const { createEditor } = await import('/@id/@orden/editor')
  const note = createEditor({ parent: document.body, doc: 'Words here' })
  note.focus()
  note.dispatch({ selection: { anchor: 5 } })
  window.__read = () => note.state.doc.toString()
  window.__inNote = () => document.activeElement === note.contentDOM
  window.__owe = async () => {
    const layer = document.createElement('div')
    layer.className = 'orden-layer'
    const field = document.createElement('input')
    layer.append(field)
    document.body.append(layer)
    const off = overlays.show(() => undefined)
    field.focus()
    window.__said.length = 0
    layer.remove()
    off()
  }
}
"""
KEYS = [("x", "Wordsx here"), ("Backspace", "Words here"), ("Enter", "Words\n here"), ("y", "Words\ny here")]
def drive(browser: Any) -> None:
    page = DRIVE.page(browser)
    page.add_init_script(CRATE)
    page.route("**/bare", lambda route: route.fulfill(body="<!doctype html><title>bare</title><body>", content_type="text/html"))
    page.goto(f"{DRIVE.origin}/bare")
    page.evaluate(START)
    for key, wanted in KEYS:
        page.evaluate("() => window.__owe()")
        DRIVE.wait_for(page, "window.__said.includes('keyboard_back') && document.activeElement === document.body", "the keyboard owed to a page")
        page.keyboard.press(key)
        DRIVE.wait_for(page, "window.__inNote()", f"the note to have the keyboard after {key}")
        page.evaluate("() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")
        read = page.evaluate("() => window.__read()")
        said = page.evaluate("() => window.__said")
        here = said[said.index("keyboard_back"):].count("keyboard_here")
        DRIVE.say(f"{key}: the note reads {read!r}, the crate heard {said}")
        if read != wanted or here != 1:
            DRIVE.wrong(f"{key} typed while the keyboard was owed to a page never shown: {read!r} for {wanted!r}, told {here} times")
raise SystemExit(DRIVE.run(drive, "a key typed while the keyboard is owed to a page never shown lands once where the keyboard was"))
