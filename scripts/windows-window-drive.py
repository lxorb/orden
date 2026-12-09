from __future__ import annotations
import argparse
import ctypes
import json
import os
import pathlib
import secrets
import statistics
import subprocess
import tempfile
import threading
import time
from ctypes import wintypes
from typing import Any
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint

u32 = ctypes.WinDLL("user32", use_last_error=True)
shcore = ctypes.WinDLL("shcore")
shell32 = ctypes.WinDLL("shell32")
ctypes.WinDLL("winmm").timeBeginPeriod(1)
u32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
u32.CreateWindowExW.restype = wintypes.HWND
u32.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD, *[ctypes.c_int] * 4, wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID]
u32.MoveWindow.argtypes = [wintypes.HWND, *[ctypes.c_int] * 4, wintypes.BOOL]
shell32.SHAppBarMessage.argtypes = [wintypes.DWORD, ctypes.c_void_p]
u32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
u32.MonitorFromPoint.restype = wintypes.HANDLE
u32.MonitorFromPoint.argtypes = [wintypes.POINT, wintypes.DWORD]
u32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
u32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, *[ctypes.c_int] * 4, wintypes.UINT]
u32.SystemParametersInfoW.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.c_void_p, wintypes.UINT]
Frame = tuple[int, int, int, int]
NORMAL = (1180, 760)
APP_CLASS = "Tauri Window"
class MonitorInfo(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("monitor", wintypes.RECT), ("work", wintypes.RECT), ("flags", wintypes.DWORD)]
class AppBar(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("hwnd", wintypes.HWND), ("message", wintypes.UINT), ("edge", wintypes.UINT), ("rc", wintypes.RECT), ("param", wintypes.LPARAM)]
class Mode(ctypes.Structure):
    _fields_ = [
        ("name", ctypes.c_wchar * 32), ("spec", ctypes.c_uint16), ("driver", ctypes.c_uint16), ("size", ctypes.c_uint16),
        ("extra", ctypes.c_uint16), ("fields", ctypes.c_uint32), ("position", ctypes.c_int32 * 2), ("orientation", ctypes.c_uint32),
        ("output", ctypes.c_uint32), ("printing", ctypes.c_int16 * 5), ("form", ctypes.c_wchar * 32), ("pixels", ctypes.c_uint16),
        ("bits", ctypes.c_uint32), ("width", ctypes.c_uint32), ("height", ctypes.c_uint32), ("flags", ctypes.c_uint32),
        ("frequency", ctypes.c_uint32), ("rest", ctypes.c_uint32 * 8),
    ]
def rect(one: wintypes.RECT) -> Frame:
    return one.left, one.top, one.right - one.left, one.bottom - one.top
def monitor() -> MonitorInfo:
    info = MonitorInfo(size=ctypes.sizeof(MonitorInfo))
    u32.GetMonitorInfoW(u32.MonitorFromPoint(wintypes.POINT(0, 0), 1), ctypes.byref(info))
    return info
def work() -> Frame:
    return rect(monitor().work)
def scale() -> float:
    dpi_x, dpi_y = wintypes.UINT(), wintypes.UINT()
    shcore.GetDpiForMonitor(u32.MonitorFromPoint(wintypes.POINT(0, 0), 1), 0, ctypes.byref(dpi_x), ctypes.byref(dpi_y))
    return dpi_x.value / 96
def screen() -> str:
    return f"monitor {rect(monitor().monitor)} work {work()} scale {scale()}"
def modes() -> list[tuple[int, int]]:
    found, mode, index = set(), Mode(size=ctypes.sizeof(Mode)), 0
    while u32.EnumDisplaySettingsW(None, index, ctypes.byref(mode)):
        found.add((mode.width, mode.height))
        index += 1
    return sorted(found)
def wear(size: tuple[int, int]) -> None:
    mode = Mode(size=ctypes.sizeof(Mode))
    u32.EnumDisplaySettingsW(None, -1, ctypes.byref(mode))
    mode.width, mode.height, mode.fields = *size, 0x80000 | 0x100000
    said = u32.ChangeDisplaySettingsW(ctypes.byref(mode), 0)
    time.sleep(3)
    print(f"display {size}: {said}, {screen()}", flush=True)
def zoom(steps: int) -> None:
    said = u32.SystemParametersInfoW(0x009F, ctypes.c_uint(steps).value, None, 1)
    time.sleep(3)
    print(f"scale step {steps}: {said}, {screen()}", flush=True)
def taskbar(side: str) -> AppBar:
    edge = ["left", "top", "right"].index(side)
    x, y, width, height = rect(monitor().monitor)
    thick = round(48 * scale())
    bar = AppBar(size=ctypes.sizeof(AppBar), hwnd=u32.CreateWindowExW(0x80, "STATIC", "bar", 0x80000000, 0, 0, 1, 1, None, None, None, None), edge=edge)
    bar.rc = wintypes.RECT(*{
        "left": (x, y, x + thick, y + height),
        "top": (x, y, x + width, y + thick),
        "right": (x + width - thick, y, x + width, y + height),
    }[side])
    shell32.SHAppBarMessage(0, ctypes.byref(bar))
    shell32.SHAppBarMessage(2, ctypes.byref(bar))
    shell32.SHAppBarMessage(3, ctypes.byref(bar))
    u32.MoveWindow(bar.hwnd, bar.rc.left, bar.rc.top, bar.rc.right - bar.rc.left, bar.rc.bottom - bar.rc.top, True)
    u32.ShowWindow(bar.hwnd, 4)
    time.sleep(1)
    print(f"taskbar {side}: {rect(bar.rc)}, {screen()}", flush=True)
    return bar
def gone(bar: AppBar) -> None:
    shell32.SHAppBarMessage(1, ctypes.byref(bar))
    u32.DestroyWindow(bar.hwnd)
    time.sleep(1)
def windows(pid: int) -> dict[int, Frame]:
    found: dict[int, Frame] = {}
    def each(hwnd: int, _: int) -> bool:
        owner = wintypes.DWORD()
        u32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value != pid or not u32.IsWindowVisible(hwnd) or u32.IsIconic(hwnd):
            return True
        name = ctypes.create_unicode_buffer(64)
        u32.GetClassNameW(hwnd, name, 64)
        if name.value != APP_CLASS:
            return True
        inside = wintypes.RECT()
        corner = wintypes.POINT(0, 0)
        u32.GetClientRect(hwnd, ctypes.byref(inside))
        u32.ClientToScreen(hwnd, ctypes.byref(corner))
        found[int(hwnd)] = (corner.x, corner.y, inside.right, inside.bottom)
        return True
    u32.EnumWindows(ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(each), 0)
    return found
def centred(area: Frame, size: tuple[float, float]) -> Frame:
    width, height = min(round(size[0] * scale()), area[2]), min(round(size[1] * scale()), area[3])
    return area[0] + (area[2] - width) // 2, area[1] + (area[3] - height) // 2, width, height
def within(frame: Frame, area: Frame) -> bool:
    return (
        frame[0] >= area[0] - 1
        and frame[1] >= area[1] - 1
        and frame[0] + frame[2] <= area[0] + area[2] + 1
        and frame[1] + frame[3] <= area[1] + area[3] + 1
    )
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path) -> None:
        self.exe, self.config, self.out = exe, config_of(identifier), out
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-window-"))
        self.process: subprocess.Popen[bytes]
        self.app: App
        self.seen: list[tuple[float, Frame]] = []
        self.firsts: list[float] = []
        self.problems: list[str] = []
        self.case = ""
    def watch(self, process: subprocess.Popen[bytes], began: float, seen: list[tuple[float, Frame]]) -> None:
        while process.poll() is None and time.monotonic() - began < 60:
            for frame in windows(process.pid).values():
                if not seen or seen[-1][1] != frame:
                    seen.append((round(time.monotonic() - began, 3), frame))
            if seen and time.monotonic() - began > seen[0][0] + 4:
                return
            time.sleep(0.001)
    def start(self, case: str) -> Frame:
        self.case = case
        secret = secrets.token_hex(32)
        self.config.mkdir(parents=True, exist_ok=True)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True, "pid": 0}))
        print(f"{case}: {screen()}, kept {self.kept()}", flush=True)
        self.seen = []
        began = time.monotonic()
        self.process = subprocess.Popen(
            [str(self.exe)],
            env={**os.environ, "ORDEN_SPACES_DIR": str(self.spaces)},
            cwd=str(self.exe.parent),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        watching = threading.Thread(target=self.watch, args=(self.process, began, self.seen))
        watching.start()
        self.app = endpoint(self.config, self.process.pid, secret)
        self.app.until("return true", 60)
        watching.join(70)
        print(f"  frames {self.seen}", flush=True)
        self.shot()
        if self.seen:
            self.firsts.append(self.seen[0][0])
        if len(self.seen) != 1:
            self.wrong(f"{len(self.seen)} frames on the way up, not one")
        return self.seen[-1][1] if self.seen else (0, 0, 0, 0)
    def hwnd(self) -> int:
        return next(iter(windows(self.process.pid)), 0)
    def shot(self) -> None:
        subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
             "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;"
             "$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height;"
             "[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left,$b.Top,0,0,$i.Size);"
             f"$i.Save('{self.out / (self.case.replace(' ', '-') + '.png')}')"],
            capture_output=True, check=False, timeout=60,
        )
    def kept(self) -> str | None:
        path = self.config / "window.json"
        return path.read_text() if path.exists() else None
    def keep(self, **place: Any) -> None:
        self.config.mkdir(parents=True, exist_ok=True)
        (self.config / "window.json").write_text(json.dumps(place))
    def wrong(self, what: str) -> None:
        self.problems.append(f"{self.case}: {what}")
        print(f"  FAILED: {what}", flush=True)
    def same(self, what: str, got: Frame, wanted: Frame) -> None:
        print(f"  {what}: {got}, wanted {wanted}", flush=True)
        if any(abs(one - other) > 2 for one, other in zip(got, wanted)):
            self.wrong(f"{what} is {got}, not {wanted}")
    def inside(self, got: Frame) -> None:
        area = work()
        print(f"  {got} in {area}", flush=True)
        if not within(got, area):
            self.wrong(f"{got} is over the edge of {area}")
    def settled(self) -> Frame:
        time.sleep(2)
        return next(iter(windows(self.process.pid).values()), (0, 0, 0, 0))
    def put(self, frame: Frame) -> Frame:
        u32.SetWindowPos(self.hwnd(), None, *frame, 0x0004 | 0x0010)
        return self.settled()
    def show(self, how: int) -> Frame:
        u32.ShowWindow(self.hwnd(), how)
        return self.settled()
    def quit(self) -> None:
        hwnd = self.hwnd()
        if hwnd:
            u32.PostMessageW(hwnd, 0x0010, 0, 0)
        try:
            self.process.wait(30)
        except subprocess.TimeoutExpired:
            self.wrong("did not quit")
            ended(self.process)
        time.sleep(1)
    def first(self, case: str) -> Frame:
        (self.config / "window.json").unlink(missing_ok=True)
        got = self.start(case)
        self.inside(got)
        self.same("first", got, centred(work(), NORMAL))
        return got
def driven(drive: Drive) -> None:
    found = modes()
    print(f"display modes {found}\n{screen()}", flush=True)
    drive.first("first")
    area = work()
    left = drive.put((area[0] + 40, area[1] + 30, 800, 500))
    drive.quit()
    drive.same("normal", drive.start("left normal"), left)
    drive.same("maximized", drive.show(3), area)
    drive.quit()
    drive.same("maximized", drive.start("left maximized"), area)
    drive.same("restored", drive.show(9), left)
    drive.quit()
    drive.keep(x=5000, y=-3000, width=900, height=600, maximized=False, scale=1)
    drive.same("back", drive.start("on a screen that has gone"), centred(area, (900, 600)))
    drive.quit()
    drive.keep(x=5000, y=-3000, width=900, height=600, maximized=True, scale=1)
    drive.same("back maximized", drive.start("maximized on a screen that has gone"), area)
    drive.quit()
    drive.keep(x=0, y=0, width=3000, height=2000, maximized=False, scale=1)
    drive.inside(drive.start("larger than the screen"))
    drive.quit()
    for side in ["left", "top", "right"]:
        bar = taskbar(side)
        if work() == area:
            drive.wrong(f"a bar on the {side} did not take from {area}")
        drive.first(f"first with a bar on the {side}")
        drive.quit()
        gone(bar)
    large = next((one for one in [(1920, 1080), (1680, 1050), (1600, 900), (1280, 1024)] if one in found), None)
    if large:
        wear(large)
        drive.first("first on a larger screen")
        drive.quit()
        for steps in [1, 2, 4]:
            zoom(steps)
            drive.first(f"first at scale step {steps}")
            area = work()
            left = drive.put((area[0] + 40, area[1] + 30, round(700 * scale()), round(450 * scale())))
            drive.quit()
            drive.same("normal", drive.start(f"left normal at scale step {steps}"), left)
            drive.quit()
        zoom(0)
    if (1600, 1200) in found:
        wear((1600, 1200))
        zoom(4)
        drive.first("first at scale step 4 on 1600x1200")
        drive.quit()
        zoom(0)
def main() -> None:
    asked = argparse.ArgumentParser()
    asked.add_argument("--exe", type=pathlib.Path, required=True)
    asked.add_argument("--identifier", required=True)
    asked.add_argument("--out", type=pathlib.Path, default=pathlib.Path("windows-window"))
    args = asked.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    drive = Drive(args.exe.resolve(), args.identifier, args.out.resolve())
    fresh(drive.config)
    try:
        driven(drive)
    finally:
        if hasattr(drive, "process") and drive.process.poll() is None:
            ended(drive.process)
    if drive.firsts:
        print(f"first frame after {statistics.median(drive.firsts):.3f} s (median), {drive.firsts}", flush=True)
    print("\n".join(drive.problems) or "every window opened where it should", flush=True)
    raise SystemExit(1 if drive.problems else 0)
if __name__ == "__main__":
    main()
