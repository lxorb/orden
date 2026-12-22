from __future__ import annotations
import argparse
import json
import pathlib
import secrets
import subprocess
import sys
import threading
import time
from typing import Any
import Quartz
from AppKit import NSScreen
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint, keyed, pulled_until

Frame = tuple[int, int, int, int]
NORMAL = (1180, 760)
DO = "const i = window.__TAURI_INTERNALS__;"
BAR = 19
DOCK_SETTLES = 8
SPOTS = f"""
const first = (wanted) => {{
  for (let x = 90; x < innerWidth - 20; x += 4) {{
    const one = document.elementFromPoint(x, {BAR})
    if (one && wanted(one)) return x
  }}
}}
return {{
  button: first((one) => one.closest('button')),
  empty: first((one) => one.getAttribute('data-tauri-drag-region') === ''),
}}
"""
def screen_now() -> dict[str, Any]:
    screen = NSScreen.screens()[0]
    full, work = screen.frame(), screen.visibleFrame()
    top = full.size.height - work.origin.y - work.size.height
    return {
        "full": [full.size.width, full.size.height],
        "work": [work.origin.x, top, work.size.width, work.size.height],
        "scale": screen.backingScaleFactor(),
    }
def modes() -> list[tuple[int, int]]:
    found = Quartz.CGDisplayCopyAllDisplayModes(Quartz.CGMainDisplayID(), None)
    return sorted({(Quartz.CGDisplayModeGetWidth(one), Quartz.CGDisplayModeGetHeight(one)) for one in found})
def wear(size: tuple[int, int]) -> None:
    display = Quartz.CGMainDisplayID()
    for one in Quartz.CGDisplayCopyAllDisplayModes(display, None):
        if (Quartz.CGDisplayModeGetWidth(one), Quartz.CGDisplayModeGetHeight(one)) == size:
            _, held = Quartz.CGBeginDisplayConfiguration(None)
            Quartz.CGConfigureDisplayWithDisplayMode(held, display, one, None)
            Quartz.CGCompleteDisplayConfiguration(held, Quartz.kCGConfigureForSession)
            break
    time.sleep(4)
def dock(side: str) -> None:
    subprocess.run(["defaults", "write", "com.apple.dock", "orientation", side], check=True)
    subprocess.run(["killall", "Dock"], check=False)
    time.sleep(6)
def work() -> Frame:
    said = subprocess.run([sys.executable, __file__, "--screen"], capture_output=True, text=True, check=True).stdout
    print(f"  screen {said.strip()}", flush=True)
    x, y, width, height = json.loads(said)["work"]
    return round(x), round(y), round(width), round(height)
def windows(pid: int) -> dict[int, Frame]:
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    found = {}
    for one in listed:
        if one["kCGWindowOwnerPID"] == pid and one["kCGWindowLayer"] == 0 and one.get("kCGWindowAlpha", 1) > 0:
            at = one["kCGWindowBounds"]
            found[int(one["kCGWindowNumber"])] = tuple(round(at[key]) for key in ("X", "Y", "Width", "Height"))
    return found
class Drive:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path) -> None:
        self.exe, self.config, self.out = exe, config_of(identifier), out
        self.process: subprocess.Popen[bytes]
        self.app: App
        self.seen: list[tuple[float, Frame]] = []
        self.problems: list[str] = []
        self.case = ""
    def watch(self, process: subprocess.Popen[bytes], began: float, seen: list[tuple[float, Frame]]) -> None:
        while process.poll() is None and time.monotonic() - began < 60 and process is self.process:
            for frame in windows(process.pid).values():
                if not seen or seen[-1][1] != frame:
                    seen.append((round(time.monotonic() - began, 3), frame))
            if seen and time.monotonic() - began > seen[0][0] + 4:
                return
            time.sleep(0.004)
    def reopened(self, case: str) -> Frame:
        self.case, self.seen = case, []
        self.asked("plugin:window|close", "{ label: `main` }")
        time.sleep(3)
        print(f"{case}: closed {windows(self.process.pid)}, kept {self.kept()}", flush=True)
        watching = threading.Thread(target=self.watch, args=(self.process, time.monotonic(), self.seen))
        watching.start()
        subprocess.run(["open", str(self.exe.parents[2])], check=True)
        watching.join(70)
        self.app.until("return true", 60)
        return self.came_up()
    def came_up(self) -> Frame:
        print(f"  frames {self.seen}", flush=True)
        self.shot()
        if len(self.seen) != 1:
            self.wrong(f"{len(self.seen)} frames on the way up, not one")
        return self.seen[-1][1] if self.seen else (0, 0, 0, 0)
    def start(self, case: str) -> Frame:
        self.case = case
        secret = secrets.token_hex(32)
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True, "pid": 0}))
        print(f"{case}: kept {self.kept()}", flush=True)
        self.seen = []
        self.process = subprocess.Popen([str(self.exe)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        watching = threading.Thread(target=self.watch, args=(self.process, time.monotonic(), self.seen))
        watching.start()
        self.app = endpoint(self.config, self.process.pid, secret)
        self.app.until("return true", 60)
        watching.join(70)
        return self.came_up()
    def shot(self) -> None:
        subprocess.run(["screencapture", "-x", str(self.out / f"{self.case.replace(' ', '-')}.png")], check=False)
    def kept(self) -> str | None:
        path = self.config / "window.json"
        return path.read_text() if path.exists() else None
    def keep(self, **place: Any) -> None:
        (self.config / "window.json").write_text(json.dumps(place))
    def wrong(self, what: str) -> None:
        self.problems.append(f"{self.case}: {what}")
        print(f"  FAILED: {what}", flush=True)
    def same(self, what: str, got: Frame, wanted: Frame) -> None:
        print(f"  {what}: {got}, wanted {wanted}", flush=True)
        if any(abs(one - other) > 1 for one, other in zip(got, wanted)):
            self.wrong(f"{what} is {got}, not {wanted}")
    def asked(self, command: str, args: str = "{}") -> Any:
        return self.app.eval(f"{DO} return (await i.invoke('{command}', {args})) ?? true")
    def settled(self) -> Frame:
        time.sleep(2.5)
        return next(iter(windows(self.process.pid).values()), (0, 0, 0, 0))
    def zoomed(self) -> Frame:
        print(f"  zoom {self.asked('plugin:window|toggle_maximize', '{ label: `main` }')}", flush=True)
        return self.settled()
    def moves(self, what: str) -> bool:
        frame = self.settled()
        spots = self.app.eval(SPOTS)
        moved = lambda: next(iter(windows(self.process.pid).values()), frame)[:2] != frame[:2]
        said = pulled_until((frame[0] + spots[what], frame[1] + BAR), moved) is True
        print(f"  {what} of {spots} pulled from {frame}, moved the window: {said}", flush=True)
        return said
    def quit(self) -> None:
        subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {self.process.pid}) to true', "-e", 'tell application "System Events" to keystroke "q" using command down'], check=False, timeout=30)
        try:
            self.process.wait(20)
        except subprocess.TimeoutExpired:
            self.wrong("did not quit")
            ended(self.process)
        time.sleep(1)
def within(frame: Frame, area: Frame) -> bool:
    return (
        frame[0] >= area[0] - 1
        and frame[1] >= area[1] - 1
        and frame[0] + frame[2] <= area[0] + area[2] + 1
        and frame[1] + frame[3] <= area[1] + area[3] + 1
    )
def driven(drive: Drive) -> None:
    found = modes()
    print(f"display modes {found}", flush=True)
    large = next((one for one in [(1920, 1080), (1680, 1050), (1600, 900)] if one in found), found[-1])
    small = next((one for one in [(1280, 800), (1280, 720), (1280, 960), (1024, 768)] if one in found), found[0])
    wear(large)
    area = work()
    drive.same("first", drive.start("first"), area)
    drive.asked("new_window")
    time.sleep(4)
    print(f"  with a second window {windows(drive.process.pid)}", flush=True)
    second = [one for one in windows(drive.process.pid).values() if one[2:] == NORMAL]
    if len(second) != 1:
        drive.wrong("the second window did not open at its own size")
    drive.asked("plugin:window|close", "{ label: `orden-2` }")
    time.sleep(1)
    drive.quit()
    drive.same("again", drive.start("again"), area)
    normal = drive.zoomed()
    drive.same("zoomed back", normal, (area[0] + (area[2] - NORMAL[0]) // 2, area[1], *NORMAL))
    drive.quit()
    drive.same("normal", drive.start("left normal"), normal)
    drive.same("zoomed", drive.zoomed(), area)
    drive.quit()
    drive.same("zoomed", drive.start("left zoomed"), area)
    drive.same("zoomed", drive.reopened("closed and opened from the Dock"), area)
    print(f"  full screen {drive.asked('window_fullscreen', '{ on: true }')}", flush=True)
    print(f"  {drive.settled()}", flush=True)
    drive.quit()
    drive.same("zoomed", drive.start("left full screen over zoomed"), area)
    drive.same("zoomed back", drive.zoomed(), normal)
    drive.asked("window_fullscreen", "{ on: true }")
    print(f"  {drive.settled()}", flush=True)
    drive.quit()
    drive.same("normal", drive.start("left full screen over normal"), normal)
    drive.quit()
    away = {"x": large[0] + 400, "y": -300, "width": 900, "height": 600, "scale": 1}
    drive.keep(**away, maximized=False)
    back = (area[0] + (area[2] - 900) // 2, area[1] + (area[3] - 600) // 2, 900, 600)
    drive.same("back", drive.start("on a screen that has gone"), back)
    drive.quit()
    drive.keep(**away, maximized=True)
    drive.same("back zoomed", drive.start("zoomed on a screen that has gone"), area)
    drive.quit()
    corner = {"x": area[0] + area[2] - 1100, "y": area[1] + area[3] - 700, "width": 1100, "height": 700, "scale": 1}
    drive.keep(**corner, maximized=False)
    drive.start("in the corner")
    print(f"  {drive.zoomed()}", flush=True)
    cornered = drive.zoomed()
    drive.quit()
    wear(small)
    smaller = work()
    fitted = drive.start("a smaller screen")
    print(f"  {cornered} is now {fitted}", flush=True)
    if not within(fitted, smaller):
        drive.wrong(f"{fitted} is over the edge of {smaller}")
    drive.same("zoomed", drive.zoomed(), work())
    drive.quit()
    wear(large)
    drive.same("zoomed", drive.start("zoomed and a larger screen"), work())
    drive.case = "the screen changes under an open window"
    for size in [small, large]:
        wear(size)
        frame, area = drive.settled(), work()
        print(f"  on {size}: {frame}, wanted {area}", flush=True)
        if frame[:3] != area[:3] or abs(frame[3] - area[3]) > DOCK_SETTLES:
            drive.wrong(f"on {size} the window is {frame} and does not fill {area}")
    drive.case = "pulled by the tab bar"
    keyed(drive.process.pid, drive.app)
    drive.zoomed()
    if drive.moves("button"):
        drive.wrong("a button in the tab bar moves the window")
    if not drive.moves("empty"):
        drive.wrong("the empty tab bar does not move the window")
    drive.quit()
    for side in ["left", "right"]:
        dock(side)
        (drive.config / "window.json").unlink(missing_ok=True)
        beside = work()
        drive.same("first", drive.start(f"first with the Dock {side}"), beside)
        drive.quit()
    dock("bottom")
def main() -> None:
    asked = argparse.ArgumentParser()
    asked.add_argument("--screen", action="store_true")
    asked.add_argument("--exe", type=pathlib.Path)
    asked.add_argument("--identifier")
    asked.add_argument("--out", type=pathlib.Path, default=pathlib.Path("mac-window"))
    args = asked.parse_args()
    if args.screen:
        print(json.dumps(screen_now()))
        return
    args.out.mkdir(parents=True, exist_ok=True)
    drive = Drive(args.exe.resolve(), args.identifier, args.out)
    fresh(drive.config)
    driven(drive)
    print("\n".join(drive.problems) or "every window opened where it should", flush=True)
    raise SystemExit(1 if drive.problems else 0)
if __name__ == "__main__":
    main()
