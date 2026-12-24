from __future__ import annotations
import argparse
import pathlib
import time
import Quartz
from PIL import ImageGrab
from native_app import Driven, run, waited

S, I, L, B = 1, 34, 37, 11
CMD, CTRL, SHIFT, OPT = (
    Quartz.kCGEventFlagMaskCommand,
    Quartz.kCGEventFlagMaskControl,
    Quartz.kCGEventFlagMaskShift,
    Quartz.kCGEventFlagMaskAlternate,
)
SIDES = "return { left: orden.workspace.openOn('left') !== null, right: orden.workspace.openOn('right') !== null }"
def key(code: int, flags: int) -> None:
    for down in (True, False):
        event = Quartz.CGEventCreateKeyboardEvent(None, code, down)
        Quartz.CGEventSetFlags(event, flags)
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, event)
        time.sleep(0.05)
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    app.output = open(args.out / "app.log", "wb")
    app.gentle = True
    app.start()
    def pressed(name: str, code: int, flags: int, side: str | None) -> None:
        app.front()
        app.eval("document.activeElement instanceof HTMLElement && document.activeElement.blur(); return true")
        before = app.eval(SIDES)
        key(code, flags)
        want = {one: before[one] != (one == side) for one in ("left", "right")} if isinstance(before, dict) else None
        waited(lambda: app.eval(SIDES) == want, 1.5)
        turned = waited(lambda: app.eval(SIDES) != want, 1.5)
        after = app.eval(SIDES)
        ImageGrab.grab().save(args.out / f"{name.replace('+', '-')}-{len(list(args.out.glob('*.png')))}.png")
        print(f"{name}: {before} -> {after}", flush=True)
        if not isinstance(before, dict) or not isinstance(after, dict):
            app.wrong.append(f"{name}: the sidebars were not read: {before} {after}")
            return
        if turned or after != want:
            app.wrong.append(f"{name}: {before} -> {after}, wanted {want} and nothing after it")
    for _round in range(2):
        pressed("Ctrl+Cmd+S", S, CMD | CTRL, "left")
        pressed("Ctrl+Cmd+I", I, CMD | CTRL, "right")
    pressed("Shift+Cmd+L", L, CMD | SHIFT, None)
    pressed("Option+Cmd+B", B, CMD | OPT, None)
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
