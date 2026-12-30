from __future__ import annotations
import argparse
import http.server
import io
import json
import math
import struct
import sys
import threading
import wave
from typing import Any
from native_app import Driven, Hand, box, middle, paced, run, to_screen, waited

AWAY = 6 * 60_000
BEATS = 5
WAYS = {
    "attached": "one = document.body.appendChild(new Audio('/tone')); one.loop = true; one.play()",
    "detached": "one = new Audio('/tone'); one.loop = true; one.play()",
    "graph": "one = new AudioContext(); const from = one.createOscillator(); from.connect(one.destination); from.start(); one.pause = () => from.stop()",
    "muted": "one = document.body.appendChild(new Audio('/tone')); one.loop = one.muted = true; one.play()",
    "silent": "one = new AudioContext(); const from = one.createOscillator(), none = one.createGain(); none.gain.value = 0; from.connect(none).connect(one.destination); from.start()",
}
FRAMES = {"removed": "one.remove()", "moved": "one.src = one.src.replace('localhost', 'quiet.localhost') + '-quiet'"}
SOUNDS = ("attached", "detached", "graph", *FRAMES)
PAGE = """<!doctype html><title>%(kind)s</title><body style="margin:0;height:100vh"><script>
let one = null
addEventListener('click', () => { if (!one) { %(way)s } })
const beat = async () => {
  await fetch('/said', { method: 'POST', body: JSON.stringify({ kind: '%(kind)s', pressed: !!one, at: one?.currentTime }) })
  if (await fetch('/order-%(order)s').then((said) => said.text()) !== 'stop') return beat()
  one?.pause()
}
beat()
</script>"""
FRAME = """<!doctype html><title>frame</title><body style="margin:0"><iframe allow="autoplay" src="%(url)sin-%(kind)s" style="border:0;width:100%%;height:100vh"></iframe><script>
const one = document.querySelector('iframe')
const beat = async () => { if (await fetch('/order-%(kind)s').then((said) => said.text()) === 'stop') %(way)s; else beat() }
beat()
</script>"""
FILL = """<!doctype html><title>fill</title><body style="margin:0;height:100vh;background:#fff"><script>
let locked = false
let keys = 0
addEventListener('keydown', (event) => { if (event.key === 'ArrowLeft') keys++ })
addEventListener('click', async (event) => {
  if (event.clientY < 100) return
  await document.documentElement.requestFullscreen()
  locked = await navigator.keyboard.lock(['Escape']).then(() => true, String)
})
const beat = async () => {
  await fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'fill', at: innerWidth, pressed: !!document.fullscreenElement, tall: innerHeight === screen.height, locked, keys }) })
  const order = await fetch('/order-fill').then((said) => said.text())
  if (order === 'hang') for (const ask = new XMLHttpRequest(); ask.responseText !== 'stop'; ask.send()) ask.open('GET', '/order-hung', false)
  if (order !== 'stop') return beat()
  document.exitFullscreen()
}
beat()
</script>"""
CROSS_AT = 69
MENU = """const one = document.querySelector('.orden-layer[role=menu]')
const cut = orden.pages.of(orden.workspace.activeTabId).sent?.cut
return [!!one && document.hasFocus(), (cut?.hollows ?? []).length > 0]"""
WHOLE_WINDOW = "return await window.__TAURI_INTERNALS__.invoke('window_is_fullscreen')"
def tone() -> bytes:
    kept = io.BytesIO()
    with wave.open(kept, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(8000)
        out.writeframes(b"".join(struct.pack("<h", round(9000 * math.sin(at * 2 * math.pi * 440 / 8000))) for at in range(16000)))
    return kept.getvalue()
def walk(app: Driven, _: argparse.Namespace) -> None:
    stops = {kind: threading.Event() for kind in (*WAYS, *FRAMES, "fill", "hung", "never")}
    hangs = threading.Event()
    sound = tone()
    def answer(handler: http.server.BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
        name = handler.path[1:]
        if name == "tone":
            return 200, {"content-type": "audio/wav"}, sound
        if name == "order-fill" and hangs.is_set():
            hangs.clear()
            return 200, {"cache-control": "no-store"}, b"hang"
        if name.startswith("order-"):
            return 200, {"cache-control": "no-store"}, b"stop" if stops[name[6:]].wait(0.25) else b"go"
        if name in FRAMES:
            return 200, {}, (FRAME % {"url": site.url.replace("127.0.0.1", "localhost"), "kind": name, "way": FRAMES[name]}).encode()
        if name == "fill":
            return 200, {}, FILL.encode()
        if name in WAYS:
            return 200, {}, (PAGE % {"kind": name, "way": WAYS[name], "order": name}).encode()
        kind = name.removeprefix("in-")
        return 200, {}, (PAGE % {"kind": kind, "way": WAYS["detached"], "order": "never"}).encode() if kind in FRAMES else b""
    site = app.site(answer)
    app.start()
    hand = Hand()
    def told(kind: str) -> list[Any]:
        return [one for one in site.said[:] if one["kind"] == kind]
    def moving(kind: str) -> bool:
        since = len(told(kind))
        def went() -> bool:
            at = [one["at"] for one in told(kind)[since:]]
            return len(at) > BEATS and at[-1] != at[-2]
        return waited(went, 5) is True
    def pressed(kind: str) -> str:
        tab = app.opened(site.url + kind)
        at = middle(box(app, tab))
        def felt() -> bool:
            hand.click(*to_screen(app)(*at))
            return any(one["pressed"] for one in told(kind))
        if waited(felt, 20) is not True:
            raise SystemExit(f"{kind}: the page felt no press: {told(kind)[-1:]}")
        return tab
    def playing(tab: str) -> Any:
        return app.eval(f"return orden.pages.of({json.dumps(tab)}).playing")
    def rested(tab: str) -> bool:
        def rests() -> bool:
            frozen = app.eval(f"const one = orden.pages.of({json.dumps(tab)}); one.looked = () => {AWAY}; one.heard = () => Infinity; await orden.pages.rest({json.dumps(tab)}); await one.lulling; return one.frozen")
            if not isinstance(frozen, bool):
                raise SystemExit(f"the drive could not ask a page to rest: {frozen}")
            return frozen
        return waited(rests, 3) is True
    for kind in (*SOUNDS, "muted", "silent"):
        tab = pressed(kind)
        if not moving(kind):
            app.wrong.append(f"{kind}: a press did not start the sound: {told(kind)[-2:]}")
            continue
        sounds = kind in SOUNDS
        if waited(lambda tab=tab: playing(tab) is sounds, 5) is not True:
            app.wrong.append(f"{kind}: the tab says playing {playing(tab)}, wanted {sounds}")
        app.eval("orden.workspace.openBlank('Away', 'away'); return true")
        app.until(f"return !orden.pages.of({json.dumps(tab)}).onScreen || null")
        froze, going = rested(tab), moving(kind)
        print(f"{kind}: rested {froze}, sound goes on {going}", flush=True)
        if froze is sounds or going is not sounds:
            app.wrong.append(f"{kind}: six minutes in the background rested the page: {froze}, and its sound went on: {going}")
        if not sounds:
            continue
        stops[kind].set()
        if waited(lambda tab=tab: playing(tab) is False, 8) is not True:
            app.wrong.append(f"{kind}: the sound ended and the tab says it plays")
        elif not froze and not rested(tab):
            life = app.eval(f"const one = orden.pages.of({json.dumps(tab)}); return JSON.stringify([one.life, one.playing, one.edited])")
            app.wrong.append(f"{kind}: a tab whose sound ended never rests: {life}")
    tab = pressed("fill")
    def filled() -> Any:
        return told("fill")[-1]
    fills = f"const one = orden.pages.of({json.dumps(tab)}); return "
    def back(how: str) -> None:
        if app.until(fills + "!one.filling && one.sent?.pane.width < innerWidth || null", 8) is not True:
            app.wrong.append(f"fill: {how} and the tab still has the whole screen: {filled()}")
    def whole() -> bool:
        return app.eval(fills + "one.filling && one.sent?.pane.width === innerWidth") is True and app.eval(WHOLE_WINDOW) is True
    if waited(whole, 8) is not True:
        app.wrong.append(f"fill: the page asked for the whole screen and has it not: {filled()}")
    if waited(lambda: filled()["locked"] is True, 5) is not True:
        app.wrong.append(f"fill: the page could not lock Escape: {filled()}")
    def escaped(how: str) -> None:
        for _ in range(4 if sys.platform == "darwin" else 1):
            for down in (True, False):
                hand.key("Escape", down)
            if waited(lambda: app.eval(fills + "one.filling") is False, 2) is True:
                break
        back(f"{how}, Escape was pressed")
    def typed(how: str) -> None:
        had = filled()["keys"]
        def heard() -> bool:
            for down in (True, False):
                hand.key("Left", down)
            return waited(lambda: filled()["keys"] > had, 1) is True
        if waited(heard, 8) is not True:
            app.wrong.append(f"fill: {how} and the page hears no keys: {filled()}")
    escaped("the page runs")
    typed("Escape was pressed")
    if sys.platform == "win32":
        app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|maximize', { label: 'main' }); return true")
        app.until("return await window.__TAURI_INTERNALS__.invoke('plugin:window|is_maximized', { label: 'main' }) || null", 10)
    at = middle(box(app, tab))
    def again() -> bool:
        hand.click(*to_screen(app)(*at))
        return whole()
    if waited(again, 8) is not True:
        app.wrong.append(f"fill: the page asked once more and has it not: {filled()}")
    if waited(lambda: filled()["tall"], 5) is not True:
        app.wrong.append(f"fill: the page is not as tall as the screen: {filled()}")
    def menu() -> bool:
        hand.click(*to_screen(app)(*at), right=True)
        return waited(lambda: app.eval(MENU) == [True, True], 2 if sys.platform == "darwin" else 8) is True
    if waited(menu, 8) is not True:
        app.wrong.append(f"fill: a right click shows no menu over the whole screen: {app.eval(MENU)}")
    for down in (True, False):
        hand.key("Escape", down)
    if waited(lambda: app.eval(MENU) == [False, False], 8) is not True or not whole():
        app.wrong.append(f"fill: Escape closed the menu and with it the whole screen: {app.eval(MENU)}")
    typed("Escape closed the menu")
    for down in (True, False):
        hand.key("Tab", down)
    typed("Tab went past the end of the page")
    def cross(how: str) -> None:
        def out() -> bool:
            place, wide = to_screen(app), app.eval("return innerWidth")
            def press() -> bool:
                hand.click(*place(wide / 2, CROSS_AT))
                return app.eval(fills + "one.filling") is False
            for _, y in zip(paced(2, 0.5), (300, 0)):
                hand.move(*place(wide / 2, y))
            return waited(press, 3, 0.5) is True
        if waited(out, 15) is not True:
            app.wrong.append(f"fill: {how}, and no cross at the top edge led out")
        back(f"{how}, the cross was pressed")
        if waited(lambda: app.eval(WHOLE_WINDOW) is False, 8) is not True:
            app.wrong.append(f"fill: {how}, the cross was pressed and the window is still full screen")
    leaves = escaped if sys.platform == "darwin" else cross
    leaves("the page runs")
    if waited(lambda: filled()["pressed"] is False, 8) is not True:
        app.wrong.append(f"fill: the screen was left and the page believes it has it: {filled()}")
    typed("the screen was left")
    if waited(again, 8) is not True:
        app.wrong.append(f"fill: the page asked once it was left and has it not: {filled()}")
    hangs.set()
    if waited(lambda: not hangs.is_set(), 5) is not True:
        app.wrong.append("fill: the page was never told to hang")
    before = len(told("fill"))
    leaves("the page hangs")
    if len(told("fill")) != before:
        app.wrong.append(f"fill: the page did not hang until it was left: {filled()}")
    stops["hung"].set()
    if waited(again, 20) is not True:
        app.wrong.append(f"fill: the page asked after it hung and has it not: {filled()}")
    stops["fill"].set()
    back("the page left it")
if __name__ == "__main__":
    run(walk)
