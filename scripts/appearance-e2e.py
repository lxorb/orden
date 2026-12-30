from __future__ import annotations
import argparse
import ctypes
import pathlib
import sys
import time
from typing import Any
from fresh_app import ended
from native_app import Driven, pictured, run, waited
from probe_app import main_window

SHOTS = pathlib.Path(__file__).resolve().parent.parent / "target" / "appearance-e2e" / "shots"
DWMWA_SYSTEMBACKDROP_TYPE = 38
DWMSBT_TABBEDWINDOW = 4
FRAME = "document.documentElement.dataset.frame"
CONTROLS = "!!document.querySelector('header .controls')"
PANE = (
    "const rows = [...document.querySelectorAll('.orden-setting')].map((one) => one.textContent.replace(/\\s+/g, ' ').trim());"
    " return rows.length ? rows.filter((one) => /Frame|Translucency|Material/.test(one)) : null"
)
KEPT = "const kept = JSON.parse(localStorage.getItem('orden:modes') || '{}'); kept.frame = 'system'; localStorage.setItem('orden:modes', JSON.stringify(kept)); return true"
class Rect(ctypes.Structure):
    _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]
def frame_of(hwnd: int) -> int:
    whole, client = Rect(), Rect()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(whole))
    ctypes.windll.user32.GetClientRect(hwnd, ctypes.byref(client))
    return (whole.bottom - whole.top) - (client.bottom - client.top)
def backed(hwnd: int) -> bool:
    held = ctypes.c_int(0)
    ctypes.windll.dwmapi.DwmGetWindowAttribute(ctypes.c_void_p(hwnd), ctypes.c_uint(DWMWA_SYSTEMBACKDROP_TYPE), ctypes.byref(held), ctypes.sizeof(held))
    return held.value == DWMSBT_TABBEDWINDOW
def walk(app: Driven, _: argparse.Namespace) -> None:
    if sys.platform != "win32":
        raise SystemExit("this drive reads the Windows compositor")
    app.gentle = True
    def asked(command: str) -> dict[str, Any]:
        return app.answer("", verb="commands.run", args={"id": command})
    def themed(command: str) -> None:
        if not (said := asked(command)).get("ok"):
            app.wrong.append(f"the {command} command would not run: {said.get('error')}")
        time.sleep(1.5)
    def seen(when: str, name: str) -> tuple[int, int]:
        hwnd = waited(lambda: main_window(app.pid) or None, 60)
        if not hwnd:
            raise SystemExit(f"{when} the app has no window")
        if app.until(f"{FRAME} === 'orden' || null", 10) is not True:
            app.wrong.append(f"{when} the window says its frame is {app.eval(FRAME)!r}")
        if app.until(CONTROLS, 10) is not True:
            app.wrong.append(f"{when} Orden draws its own frame and none of its own window buttons")
        pictured(app.pid, SHOTS / f"{name}.png")
        return hwnd, frame_of(hwnd)
    app.start()
    hwnd, bare = seen("at the first start", "01-orden-frame")
    print(f"Orden's own frame: {bare}px between the window and its client area", flush=True)
    if backed(hwnd):
        app.wrong.append("the window came up with a material behind it, which is not the default")
    if asked("window-frame").get("ok"):
        app.wrong.append("the window-frame command runs on Windows, where the frame is always Orden's own")
    time.sleep(1)
    if frame_of(hwnd) != bare or app.eval(FRAME) != "orden":
        app.wrong.append(f"the frame changed to {app.eval(FRAME)!r}, {frame_of(hwnd) - bare}px more")
    themed("theme:glass")
    if backed(hwnd):
        app.wrong.append("glass put a material behind the window")
    ground = app.eval("getComputedStyle(document.body).backgroundColor")
    print(f"under glass the app's own ground is {ground}", flush=True)
    if not isinstance(ground, str) or ground == "rgba(0, 0, 0, 0)":
        app.wrong.append(f"the window's ground is transparent under glass, or was not said: {ground}")
    pictured(app.pid, SHOTS / "03-glass.png")
    app.eval("orden.settings.show('appearance'); return true")
    if (pane := app.until(PANE, 15)) != []:
        app.wrong.append(f"the Appearance pane should show no Frame, Translucency or Material row: {pane}")
    pictured(app.pid, SHOTS / "03b-the-pane.png")
    app.eval("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true")
    themed("theme:default")
    if (said := app.eval(KEPT)) is not True:
        raise SystemExit(f"the choice of the system's frame was not kept: {said}")
    time.sleep(1.5)
    ended(app.process, gentle=True)
    app.start()
    _, now = seen("after a restart that kept the system's frame", "04-remembered")
    if now != bare:
        app.wrong.append(f"a kept choice of the system's frame came back on Windows: {now}px, not {bare}px")
if __name__ == "__main__":
    run(walk)
