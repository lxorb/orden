from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import tempfile
import time
from typing import Any
import Quartz
from ApplicationServices import AXUIElementCopyAttributeValue, AXUIElementCreateApplication, AXUIElementPerformAction
from PIL import ImageGrab
from fresh_app import ended, fresh
from native_app import config_of, endpoint

S, I, L, B = 1, 34, 37, 11
CMD, CTRL, SHIFT, OPT = (
    Quartz.kCGEventFlagMaskCommand,
    Quartz.kCGEventFlagMaskControl,
    Quartz.kCGEventFlagMaskShift,
    Quartz.kCGEventFlagMaskAlternate,
)
SIDES = "return { left: orden.workspace.openOn('left') !== null, right: orden.workspace.openOn('right') !== null }"
def ax(element: Any, name: str) -> Any:
    error, value = AXUIElementCopyAttributeValue(element, name, None)
    return value if error == 0 else None
def within(element: Any, depth: int = 0) -> list[Any]:
    return [element] + ([one for child in ax(element, "AXChildren") or [] for one in within(child, depth + 1)] if depth < 6 else [])
def refuse_prompts() -> int:
    listed = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID) or []
    refused = 0
    for pid in {int(one["kCGWindowOwnerPID"]) for one in listed if one.get("kCGWindowOwnerName") == "UserNotificationCenter"}:
        for window in ax(AXUIElementCreateApplication(pid), "AXWindows") or []:
            no = next((one for one in within(window) if ax(one, "AXRole") == "AXButton" and str(ax(one, "AXTitle") or "").startswith("Don")), None)
            if no is not None and AXUIElementPerformAction(no, "AXPress") == 0:
                refused += 1
    return refused
def key(code: int, flags: int) -> None:
    for down in (True, False):
        event = Quartz.CGEventCreateKeyboardEvent(None, code, down)
        Quartz.CGEventSetFlags(event, flags)
        Quartz.CGEventPost(Quartz.kCGHIDEventTap, event)
        time.sleep(0.05)
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    config = config_of(args.identifier)
    fresh(config)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-side-spaces-"))
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}))
    wrong: list[str] = []
    process = subprocess.Popen(
        [str(args.exe.resolve())],
        env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)},
        stdout=open(args.out / "app.log", "wb"),
        stderr=subprocess.STDOUT,
    )
    try:
        app = endpoint(config, process.pid, secret, 30)
        until = time.monotonic() + 90
        while time.monotonic() < until and app.eval("return !!orden.workspace && orden.workspace.spaces.length > 0") is not True:
            time.sleep(1)
        quiet = time.monotonic() + 8
        while time.monotonic() < quiet:
            if refuse_prompts():
                print("answered the runner's local network prompt", flush=True)
                quiet = time.monotonic() + 4
            time.sleep(0.5)
        def front() -> None:
            app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }); return true")
            subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {process.pid}) to true'], check=False, timeout=30)
            time.sleep(3)
        front()
        def pressed(name: str, code: int, flags: int, side: str | None) -> None:
            if refuse_prompts():
                print(f"{name}: answered a prompt first", flush=True)
                front()
            app.eval("document.activeElement instanceof HTMLElement && document.activeElement.blur(); return true")
            before = app.eval(SIDES)
            key(code, flags)
            time.sleep(1.5)
            after = app.eval(SIDES)
            ImageGrab.grab().save(args.out / f"{name.replace('+', '-')}-{len(list(args.out.glob('*.png')))}.png")
            print(f"{name}: {before} -> {after}", flush=True)
            if not isinstance(before, dict) or not isinstance(after, dict):
                wrong.append(f"{name}: the sidebars were not read: {before} {after}")
                return
            want = {one: before[one] != (one == side) for one in ("left", "right")}
            if after != want:
                wrong.append(f"{name}: {before} -> {after}, wanted {want}")
        for _round in range(2):
            pressed("Ctrl+Cmd+S", S, CMD | CTRL, "left")
            pressed("Ctrl+Cmd+I", I, CMD | CTRL, "right")
        pressed("Shift+Cmd+L", L, CMD | SHIFT, None)
        pressed("Option+Cmd+B", B, CMD | OPT, None)
    finally:
        ended(process, gentle=True)
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    print(f"{len(wrong)} wrong", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
