from __future__ import annotations
import json
import sys
from native_app import Driven, Hand, Site, box, middle, run, to_screen, waited

PAGE = b"""<!doctype html><title>gestures</title>
<body style="margin:0">
<button id="press" style="position:fixed;inset:0;width:100%;height:100%;font:24px sans-serif">press</button>
<p id="words" style="position:fixed;left:0;top:0;margin:0">some words to copy</p>
<script>
let pressed = false
addEventListener('mousedown', (event) => { if (event.isTrusted) pressed = true }, true)
const tell = (when, what, answer) => fetch('/said', {
  method: 'POST',
  body: JSON.stringify({ when, what, answer: String(answer) }),
}).catch(() => {})
const settle = (when, what, asked) => {
  let answer
  try { answer = asked() } catch (error) { tell(when, what, 'no: ' + (error && error.name)); return }
  if (answer && typeof answer.then === 'function') {
    answer.then(() => tell(when, what, 'yes'), (error) => tell(when, what, 'no: ' + (error && error.name)))
  } else tell(when, what, answer === false ? 'no: false' : answer === 'unsupported' ? answer : 'yes')
}
const fresh = () => {
  const frame = document.createElement('iframe')
  frame.style.display = 'none'
  document.body.appendChild(frame)
  setTimeout(() => frame.remove(), 4000)
  return frames[frames.length - 1]
}
const tried = (when, only, from = window) => {
  if (!only || only === 'copy') settle(when, 'copy', () => {
    getSelection().selectAllChildren(document.getElementById('words'))
    return from.Document.prototype.execCommand.call(document, 'copy')
  })
  if (!only || only === 'clipboard') settle(when, 'clipboard', () => navigator.clipboard && from.Clipboard ? from.Clipboard.prototype.writeText.call(navigator.clipboard, 'gestures ' + when) : 'unsupported')
  if (!only || only === 'fullscreen') settle(when, 'fullscreen', () => {
    const asked = from.Element.prototype.requestFullscreen
    if (!document.fullscreenEnabled || !asked) return 'unsupported'
    const filled = asked.call(document.documentElement).then(() => document.exitFullscreen())
    return Promise.race([filled, new Promise((done) => setTimeout(() => done('pending'), 3000))]).then((answer) => {
      if (answer === 'pending') throw { name: 'pending' }
    })
  })
}
let active = 0
setInterval(() => {
  if (pressed) return
  if (navigator.userActivation && navigator.userActivation.isActive) active++
  tried('unasked')
  tried('framed', null, fresh())
}, 100)
setInterval(() => tell('engine', 'active', active), 500)
const kinds = ['copy', 'clipboard', 'fullscreen']
let next = 0
document.getElementById('press').addEventListener('click', (event) => {
  if (!event.isTrusted) return
  tell('pressed', 'heard', next + 1)
  tried('pressed', kinds[next++])
})
</script>"""
PAUSE = "await window.__TAURI_INTERNALS__.invoke('web_pause', { tab: %s, paused: false }); return true"
KINDS = ("fullscreen", "clipboard", "copy")
def heard(site: Site, when: str) -> dict[str, list[str]]:
    said: dict[str, list[str]] = {}
    for one in site.said[:]:
        if one["when"] == when:
            said.setdefault(one["what"], []).append(one["answer"])
    return said
def walk(app: Driven, _: object) -> None:
    app.start()
    site = app.site(PAGE)
    tab = app.opened(site.url)
    pane = box(app, tab)
    if not waited(lambda: bool(heard(site, "engine")), 40):
        raise SystemExit("the page never said what it heard")
    for _turn in range(12):
        tried = len(heard(site, "framed").get("copy", []))
        if app.eval(PAUSE % json.dumps(tab)) is not True:
            app.wrong.append("Orden's own script could not be run in the page")
            break
        waited(lambda tried=tried: len(heard(site, "framed").get("copy", [])) >= tried + 5, 5)
    active = heard(site, "engine").get("active", ["0"])[-1]
    print(f"web tab {tab}: activation the engine gave the page with no press: {active} times", flush=True)
    for when, through in (("unasked", ""), ("framed", " through a fresh frame's own functions")):
        unasked = heard(site, when)
        print(f"with no press{through}: {json.dumps(unasked)}", flush=True)
        for what in KINDS:
            if not unasked.get(what):
                app.wrong.append(f"the page never tried {what} with no press{through}")
            elif "yes" in unasked[what]:
                app.wrong.append(f"{what} was let through with no press{through}, after a script Orden ran in the page")
    hand, at = Hand(), to_screen(app)(*middle(pane))
    for count in range(1, 4):
        app.front()
        hand.click(*at)
        if not waited(lambda count=count: len(heard(site, "pressed")) > count, 10):
            app.wrong.append(f"press {count} at {at} was not heard, or what it asked for was never answered: {heard(site, 'pressed')}")
    after = heard(site, "pressed")
    print(f"after a real press for each at {at}: {json.dumps(after)}", flush=True)
    through = ("yes", "unsupported", "no: pending") if sys.platform == "darwin" else ("yes", "unsupported")
    for what in KINDS:
        if not any(one in through for one in after.get(what, [])):
            app.wrong.append(f"{what} was refused after a real press: {after.get(what)}")
if __name__ == "__main__":
    run(walk)
