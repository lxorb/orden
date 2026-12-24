from __future__ import annotations
import argparse
import ctypes
import importlib
import json
import pathlib
import subprocess
import sys
import tempfile
import time
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from native_app import Driven, run  # noqa: E402

pk = importlib.import_module("parity-keys-drive")
PLATFORM, MAC = pk.PLATFORM, pk.MAC
PLACES = {"E": (26, 0x12, 14), "F": (41, 0x21, 3), "T": (28, 0x14, 17), "Y": (29, 0x15, 16), "K": (45, 0x25, 40)}
LAYOUTS = {
    "qwerty": {"f": "F", "t": "T", "x": ["-layout", "us"], "win": "00000409", "mac": "com.apple.keylayout.US"},
    "colemak": {"f": "E", "t": "F", "x": ["-layout", "us", "-variant", "colemak"], "mac": "com.apple.keylayout.Colemak"},
    "dvorak": {"f": "Y", "t": "K", "x": ["-layout", "us", "-variant", "dvorak"], "win": "00010409", "mac": "com.apple.keylayout.Dvorak"},
    "colemak-second": {"f": "E", "t": "F", "x": ["-layout", "us,us", "-variant", ",colemak", "-option", "grp:alt_shift_toggle"], "second": True},
    "ru": {"f": "F", "x": ["-layout", "ru,us"], "win": "00000419", "mac": "com.apple.keylayout.Russian"},
}
PICK = """import Carbon
let id = CommandLine.arguments[1]
let found = TISCreateInputSourceList([kTISPropertyInputSourceID as String: id] as CFDictionary, true).takeRetainedValue() as! [TISInputSource]
guard let one = found.first else { print("missing"); exit(1) }
TISEnableInputSource(one)
TISSelectInputSource(one)
Thread.sleep(forTimeInterval: 0.5)
let now = TISCopyCurrentKeyboardInputSource().takeRetainedValue()
let named = Unmanaged<CFString>.fromOpaque(TISGetInputSourceProperty(now, kTISPropertyInputSourceID)).takeUnretainedValue() as String
print(named)
"""
FINDS = "[...document.querySelectorAll('.findbar')].filter((one) => one.getBoundingClientRect().width > 0).length"
HEARD_KEYS = "(() => { if (!window.__heard) { window.__heard = []; addEventListener('keydown', (e) => window.__heard.push([e.key, e.code, String(e.target?.className || e.target?.tagName || '').slice(0, 40), null]), true); addEventListener('keydown', (e) => { const last = window.__heard.at(-1); if (last) last[3] = e.defaultPrevented }) } window.__heard.length = 0; return true })()"
def chosen(layout: str) -> tuple[str, Any]:
    names = {"latin": ["colemak", "dvorak"], "second": ["colemak-second"]}.get(layout, [layout])
    if PLATFORM == "windows":
        names = [one for one in names if "win" in LAYOUTS[one]]
    for name in names:
        one = LAYOUTS[name]
        if PLATFORM == "linux":
            said = subprocess.run(["setxkbmap", *one["x"]], capture_output=True, text=True, check=False)
            print(f"setxkbmap {' '.join(one['x'])}: {said.returncode} {said.stderr.strip()}", flush=True)
            if said.returncode == 0 and one.get("second"):
                keys = pk.Input()
                alt, shift = keys.code_of("Alt"), keys.code_of("Shift")
                for kind, code in ((keys.X.KeyPress, alt), (keys.X.KeyPress, shift), (keys.X.KeyRelease, shift), (keys.X.KeyRelease, alt)):
                    keys.xtest.fake_input(keys.display, kind, code)
                    keys.display.sync()
                    time.sleep(0.05)
                print("the second layout group locked with Alt+Shift", flush=True)
            if said.returncode == 0:
                return name, None
        elif MAC:
            script = pathlib.Path(tempfile.mkdtemp(prefix="orden-layout-")) / "pick.swift"
            script.write_text(PICK, encoding="utf-8")
            said = subprocess.run(["swift", str(script), one["mac"]], capture_output=True, text=True, check=False, timeout=240)
            print(f"input source {one['mac']}: {said.returncode} {said.stdout.strip()} {said.stderr.strip()[-300:]}", flush=True)
            if said.returncode == 0 and said.stdout.strip().endswith(one["mac"]):
                return name, None
        else:
            user32 = ctypes.WinDLL("user32", use_last_error=True)
            user32.LoadKeyboardLayoutW.restype = ctypes.c_void_p
            hkl = user32.LoadKeyboardLayoutW(one["win"], 0x1)
            held = ctypes.c_void_p(hkl)
            user32.SystemParametersInfoW(0x5A, 0, ctypes.byref(held), 0x2)
            print(f"keyboard layout {one['win']}: {hkl}", flush=True)
            if hkl:
                return name, hkl
    raise SystemExit(f"no {layout} layout could be chosen on {PLATFORM}")
class Places:
    def __init__(self, keys: Any) -> None:
        self.keys = keys
    def scan(self, code: int, down: bool) -> None:
        one = self.keys.INPUT(type=1)
        one.u.ki = self.keys.KEYBDINPUT(wVk=0, wScan=code, dwFlags=0x8 | (0 if down else 0x2), time=0, dwExtraInfo=0)
        self.keys.send(one)
        time.sleep(0.03)
    def press(self, place: str, mod: bool) -> None:
        x, win, mac = PLACES[place]
        if PLATFORM == "windows":
            if mod:
                self.scan(0x1D, True)
            self.scan(win, True)
            self.scan(win, False)
            if mod:
                self.scan(0x1D, False)
        elif MAC:
            Q = self.keys.Q
            flags = Q.kCGEventFlagMaskCommand if mod else 0
            def post(code: int, down: bool, flags: int, changed: bool = False) -> None:
                event = Q.CGEventCreateKeyboardEvent(None, code, down)
                if changed:
                    Q.CGEventSetType(event, Q.kCGEventFlagsChanged)
                Q.CGEventSetFlags(event, flags)
                Q.CGEventPost(Q.kCGHIDEventTap, event)
                time.sleep(0.03)
            if mod:
                post(55, True, flags, True)
            post(mac, True, flags)
            post(mac, False, flags)
            if mod:
                post(55, False, 0, True)
        else:
            X, xtest, display = self.keys.X, self.keys.xtest, self.keys.display
            ctrl = self.keys.code_of("Ctrl")
            for kind, code in ([(X.KeyPress, ctrl)] if mod else []) + [(X.KeyPress, x), (X.KeyRelease, x)] + ([(X.KeyRelease, ctrl)] if mod else []):
                xtest.fake_input(display, kind, code)
                display.sync()
                time.sleep(0.03)
        time.sleep(0.4)
class Check:
    def __init__(self, drive: Any, layout: str) -> None:
        self.drive, self.layout = drive, layout
        self.places = Places(drive.keys)
        self.rows: list[dict[str, Any]] = []
    def row(self, check: str, side: str, said: Any, ok: bool | None, why: str = "") -> None:
        one = {"check": check, "platform": PLATFORM, "layout": self.layout, "side": side, "said": said, "ok": ok}
        if why:
            one["why"] = why
        self.rows.append(one)
        print(f"[{self.layout} {side}] {check}: ok {ok}; {json.dumps(said)[:500]}{'; ' + why if why else ''}", flush=True)
    def staged(self, side: str) -> bool:
        self.drive.reset()
        for _ in range(2):
            if self.drive.js(f"{FINDS}") in (0, None):
                break
            self.drive.keys.chord("Escape")
            time.sleep(0.4)
        if side == "web":
            self.drive.show(self.drive.ids["web"])
            return self.drive.focus_page()
        self.drive.show(self.drive.ids["two"])
        return self.drive.focus_note("Keyline")
    def wrote(self, side: str, place: str) -> Any:
        if side == "web":
            asked = time.monotonic()
            self.places.press(place, False)
            said = pk.page_said("main", asked + 0.3)
            return [one[1] for one in said.get("log", []) if one[0] == "keydown"][-1:]
        self.drive.js(HEARD_KEYS)
        self.places.press(place, False)
        return self.drive.js("window.__heard.map((one) => one[0])")
    def state(self) -> dict[str, Any]:
        said = self.drive.js(f"({{ tabs: orden.workspace.tabs.length, finds: {FINDS}, active: orden.workspace.activeTabId }})")
        return said if isinstance(said, dict) else {}
    def shortcut(self, side: str, letter: str, place: str) -> None:
        name = f"{'Cmd' if MAC else 'Ctrl'} with the key that writes {letter.upper()} ({place} on QWERTY)"
        if not self.staged(side):
            self.row(name, side, None, None, f"the {side} side could not be given the keyboard by a click")
            return
        self.drive.js(HEARD_KEYS)
        before = self.state()
        self.places.press(place, True)
        time.sleep(1.2)
        after = self.state()
        heard = self.drive.js("window.__heard.filter((one) => !['Control', 'Meta'].includes(one[0]))")
        tabs = (after.get("tabs") or 0) - (before.get("tabs") or 0)
        finds = (after.get("finds") or 0) - (before.get("finds") or 0)
        ok = finds > 0 and tabs == 0 if letter == "f" else tabs == 1 and finds <= 0
        said = {"new tabs": tabs, "find bars opened": finds, "keydown in the app (key, code, target, prevented)": heard, "before": before, "after": after}
        self.row(name, side, said, ok)
    def run(self, name: str) -> None:
        one = LAYOUTS[name]
        for side in ("note", "web"):
            if self.staged(side):
                self.row("the layout writes its own letter on the key", side, {"F place": self.wrote(side, "F"), "f place": self.wrote(side, one["f"])}, None, "a record of which letters the layout gives, not judged")
            for letter in ("f", "t"):
                if letter in one:
                    self.shortcut(side, letter, one[letter])
        self.drive.reset()
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--layout", choices=["qwerty", "latin", "second", "ru"], default="latin")
def walk(app: Driven, args: argparse.Namespace) -> None:
    pk.prepared(app, args.out)
    name, hkl = chosen(args.layout)
    pk.begun(app)
    drive = pk.Drive(app, app.pid, app.site(pk.answer, pk.HEARD).url + "keys", args.out)
    drive.build()
    app.front()
    if PLATFORM == "windows":
        from probe_app import main_window
        ctypes.WinDLL("user32", use_last_error=True).PostMessageW(main_window(app.pid), 0x50, 0, ctypes.c_void_p(hkl))
        time.sleep(0.5)
    check = Check(drive, name)
    check.run(name)
    drive.screen.shot().save(args.out / "end.png")
    lines = ["| layout | side | check | platform | ok | said |", "|---|---|---|---|---|---|"]
    lines += [f"| {one['layout']} | {one['side']} | {one['check']} | {one['platform']} | {'n/a' if one['ok'] is None else 'yes' if one['ok'] else 'NO'} | {json.dumps(one['said'], ensure_ascii=False)[:300]} |" for one in check.rows]
    pk.told(app, args.out, f"Layout keys, {name}", check.rows, "\n".join(lines), "layout")
if __name__ == "__main__":
    run(walk, asked)
