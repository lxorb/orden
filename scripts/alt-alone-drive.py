from __future__ import annotations
import ctypes
import time
from ctypes import wintypes
from native_app import Driven, run, waited
from probe_app import main_window

ALT = 0x12
F10 = 0x79
ESCAPE = 0x1B
SPACE = 0x20
KEY_UP = 0x0002
IN_MENU = 0x00000004
user32 = ctypes.WinDLL("user32", use_last_error=True)
class GuiThreadInfo(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("hwndActive", wintypes.HWND),
        ("hwndFocus", wintypes.HWND),
        ("hwndCapture", wintypes.HWND),
        ("hwndMenuOwner", wintypes.HWND),
        ("hwndMoveSize", wintypes.HWND),
        ("hwndCaret", wintypes.HWND),
        ("rcCaret", wintypes.RECT),
    ]
def in_menu(hwnd: int) -> bool:
    info = GuiThreadInfo(cbSize=ctypes.sizeof(GuiThreadInfo))
    asked = user32.GetGUIThreadInfo(user32.GetWindowThreadProcessId(hwnd, None), ctypes.byref(info))
    return bool(asked and info.flags & IN_MENU)
def tap(*keys: int) -> None:
    for key in keys:
        user32.keybd_event(key, 0, 0, 0)
    for key in reversed(keys):
        user32.keybd_event(key, 0, KEY_UP, 0)
def walk(app: Driven, _: object) -> None:
    app.start()
    hwnd = main_window(app.pid)
    for name, key in (("Alt", ALT), ("F10", F10), ("Alt", ALT)):
        app.front()
        tap(key)
        time.sleep(1)
        menu, said = in_menu(hwnd), app.answer("return 1 + 1", 8)
        print(f"{name} alone: menu mode {menu}, the page answered {said}", flush=True)
        if menu:
            app.wrong.append(f"{name} alone put the window's thread in menu mode")
        if said.get("value") != 2:
            app.wrong.append(f"after {name} alone the page did not answer: {said}")
        tap(ESCAPE)
        waited(lambda: not in_menu(hwnd), 5)
    app.front()
    tap(ALT, SPACE)
    shown = waited(lambda: in_menu(hwnd), 5)
    tap(ESCAPE)
    left, said = waited(lambda: not in_menu(hwnd), 5), app.answer("return 1 + 1", 8)
    print(f"Alt+Space, then Escape: the window's menu came up {shown}, gone after {left}, the page answered {said}", flush=True)
    if not shown:
        app.wrong.append("Alt+Space showed no window menu")
    if not left or said.get("value") != 2:
        app.wrong.append(f"Alt+Space and one Escape left the window's thread in menu mode {not left}, the page answering {said}")
        tap(ESCAPE)
if __name__ == "__main__":
    run(walk)
