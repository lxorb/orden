from __future__ import annotations
import argparse
import importlib
import json
import random
import time
from typing import Any, Callable
from native_app import SHELL_ROWS, App, Driven, Hand, at_prompt, box, run, shells_ended, to_screen
import tab_press

switch = importlib.import_module("web-switch-drive")
PAGES = ("red", "green")
TERMINAL = (255, 0, 255)
ARRIVES = 2.5
STAYS = 0.4
LOOK = """
const ws = orden.workspace
const pane = ws.panes.focused
const node = document.querySelector(`[data-pane="${pane.id}"]`)
const card = node ? node.querySelector(':scope > .card') : null
const kinds = { terminal: '.terminal', web: '.web', note: '.editor[data-region="editor"]' }
const shown = card
  ? Object.entries(kinds).filter(([, mark]) => [...card.querySelectorAll(mark)].some((one) => one.checkVisibility())).map(([kind]) => kind)
  : []
const held = card
  ? [...card.children].filter((one) => one.matches('.front, .editor, .kept')).map((one) => `${one.className.replace(/svelte-\\S+/g, '').trim()}${one.hidden ? ' hidden' : ''}:${one.querySelector('.terminal') ? 'terminal' : one.querySelector('.web') ? 'web' : one.querySelector('.cm-content') ? 'note' : 'empty'}`)
  : []
const strip = document.querySelector(`[data-strip="${pane.id}"] .tab.active .pick`)
return {
  front: pane.activeTabId,
  strip: strip ? strip.getAttribute('data-tab') : null,
  shown,
  held,
  overview: document.documentElement.dataset.overview || (document.querySelector('.canvas .window') ? 'windows' : null),
  style: node ? node.getAttribute('style') : null,
}
"""
WINDOWS = """
return [...document.querySelectorAll('.canvas .window')].map((one) => {
  const box = one.getBoundingClientRect()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, wide: box.width }
}).filter((one) => one.wide > 8)
"""
MIDDLE = """
const card = document.querySelector(`[data-pane="${orden.workspace.panes.focusedId}"] > .card`)
const box = card ? card.getBoundingClientRect() : null
return box && box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null
"""
TYPE = """
const field = [...document.querySelectorAll('.xterm-helper-textarea')].find((one) => one.closest('.xterm')?.offsetParent !== null)
if (field) field.dispatchEvent(new InputEvent('input', { data: TEXT, inputType: 'insertText', bubbles: true }))
return !!field
"""
HELD = """
return [...document.querySelectorAll('.terminal .xterm')].map((one) => ({
  words: [...one.querySelectorAll('.xterm-rows > div')].map((row) => row.textContent.trimEnd()).filter(Boolean).slice(-6),
  drawn: [...one.querySelectorAll('.xterm-screen > *')].map((part) => part.tagName + '.' + part.className),
  wide: one.getBoundingClientRect().width,
  named: orden.workspace.active?.shown,
}))
"""
PAINTS = """
const shown = [...document.querySelectorAll('.xterm')].find((one) => one.offsetParent !== null)
return [...(shown ? shown.querySelectorAll('.xterm-rows > div') : [])].some((row) => /line \\d+\\s*$/.test(row.textContent)) || null
"""
def painting(shell: str) -> str:
    if "powershell" in shell.lower() or "pwsh" in shell.lower():
        return (
            "$e=[char]27; $b=[char]7; $i=0; while($true){ $i++; $w=[Math]::Max(20,$Host.UI.RawUI.WindowSize.Width-1);"
            " [Console]::Write(\"$e]0;spin $i$b$e[48;2;255;0;255m\" + (\" line $i\").PadRight($w) + \"$e[0m`n\");"
            " Start-Sleep -Milliseconds 60 }"
        )
    return (
        "i=0; while :; do i=$((i+1)); printf '\\033]0;spin %s\\007\\033[48;2;255;0;255m%-*s\\033[0m\\n'"
        " \"$i\" \"$(( $(tput cols) - 1 ))\" \" line $i\"; sleep 0.06; done"
    )
def named(pixel: tuple[int, int, int]) -> str:
    if all(abs(one - other) <= 40 for one, other in zip(pixel, TERMINAL)):
        return "terminal"
    return switch.named(pixel)
class Pointer(Hand):
    def keys(self, strokes: list[tuple[str, bool]], gap: float = 0.02) -> None:
        for name, down in strokes:
            self.key(name, down)
            time.sleep(gap)
    def next_tab(self) -> None:
        self.keys([("Control_L", True), ("Tab", True), ("Tab", False), ("Control_L", False)])
    def alt_alt(self) -> None:
        self.keys([("Alt_L", True), ("Alt_L", False)], 0.03)
        time.sleep(0.04)
        self.keys([("Alt_L", True), ("Alt_L", False)], 0.03)
    def escape(self) -> None:
        self.keys([("Escape", True), ("Escape", False)])
class Drive:
    def __init__(self, app: App, pid: int, tabs: dict[str, str], luck: random.Random) -> None:
        self.app, self.pid, self.tabs, self.luck = app, pid, tabs, luck
        self.read = switch.reader()
        self.pointer = Pointer()
        self.wrong: list[str] = []
        self.unpressed: list[str] = []
        self.trail: list[str | None] = []
        self.on: Callable[[float, float], tuple[float, float]] = lambda x, y: (x, y)
        self.middle = (0, 0)
        self.away = (0, 0)
    def on_screen(self, x: float, y: float) -> tuple[int, int]:
        there = self.on(x, y)
        return round(there[0]), round(there[1])
    def placed(self) -> None:
        middle = self.app.eval(MIDDLE)
        if not isinstance(middle, dict):
            raise SystemExit(f"the pane has no place on the screen: {middle}")
        self.on = to_screen(self.app)
        self.middle = self.on_screen(middle["x"], middle["y"])
        self.away = self.on_screen(middle["x"] * 1.2, middle["y"] * 1.3)
    def kind(self, name: str) -> str:
        return "note" if name.startswith("note") else "web" if name in PAGES else "terminal"
    def colour(self, name: str) -> str:
        return name if name in PAGES else "terminal" if name == "terminal" else "other"
    def name_of(self, tab: str | None) -> str | None:
        return next((name for name, one in self.tabs.items() if one == tab), None)
    def told(self, name: str) -> str:
        self.trail = []
        self.app.eval(f"orden.workspace.activate({json.dumps(self.tabs[name])}); return true")
        return name
    def strip_back(self) -> None:
        if self.app.eval("return !!document.querySelector('[data-strip] .tab.away')") is True:
            self.pointer.escape()
            self.app.until("return !document.querySelector('[data-strip] .tab.away') || null", 3)
    def pressed(self, name: str, how: str, sure: bool = True) -> str | None:
        if sure:
            self.strip_back()
        try:
            x, y = self.on_screen(*tab_press.tab_at(self.app.eval, tab_press.pick(self.tabs[name]), name, 3.0 if sure else 0.0))
        except tab_press.Unpressable as error:
            if sure:
                self.wrong.append(str(error))
                print(f"::error::{error}", flush=True)
            return None
        self.pointer.move(x - 4, y + 1)
        time.sleep(0.03)
        self.pointer.move(x, y)
        if how == "rested":
            time.sleep(self.luck.choice([0.3, 0.7, 1.1]))
        self.pointer.press(True)
        time.sleep(0.02)
        if how == "slipped":
            self.pointer.move(x + self.luck.choice([2, 5, 8]), y + self.luck.choice([0, 1, 3]))
            time.sleep(0.03)
        self.pointer.press(False)
        time.sleep(0.02)
        self.pointer.move(*self.away)
        self.trail = []
        for wait in (0.03, 0.1, 0.2):
            time.sleep(wait)
            self.trail.append(self.front())
        return name
    def keyed(self) -> str | None:
        self.trail = []
        self.pointer.next_tab()
        time.sleep(0.15)
        return self.front()
    def overview(self) -> tuple[str, str | None]:
        self.pointer.alt_alt()
        time.sleep(self.luck.choice([0.12, 0.3, 0.6, 1.0]))
        windows = self.app.eval(WINDOWS)
        if not isinstance(windows, list) or not windows:
            self.pointer.escape()
            return "overview that never opened", self.front()
        way = self.luck.choice(["window", "window", "window", "escape", "taps"])
        if way == "window":
            one = self.luck.choice(windows)
            x, y = self.on_screen(one["x"], one["y"])
            self.pointer.move(x, y)
            time.sleep(0.05)
            self.pointer.press(True)
            time.sleep(0.03)
            self.pointer.press(False)
        elif way == "escape":
            self.pointer.escape()
        else:
            self.pointer.alt_alt()
        said = f"overview left by {way}"
        wait = self.luck.choice([0.0, 0.05, 0.15, 0.3, 0.6])
        time.sleep(wait)
        if self.luck.random() < 0.6:
            name = self.luck.choice(list(self.tabs))
            if self.pressed(name, "pressed", sure=False) is not None:
                said += f" and a press on {name} {round(wait * 1000)} ms later"
        time.sleep(0.2)
        if self.app.eval("return !!document.querySelector('.canvas .window') && document.querySelector('.orden-glyph.overview')?.getAttribute('aria-pressed') === 'true'") is True:
            self.pointer.escape()
            said += ", then Escape"
            time.sleep(0.2)
        return said, self.front()
    def front(self) -> str | None:
        return self.name_of(self.app.eval("return orden.workspace.activeTabId"))
    def column(self) -> list[tuple[int, int, int]]:
        x, y = self.middle
        return [self.read(x, y + step) for step in range(-120, 121, 40)]
    def settled(self, name: str, how: str, step: int) -> bool:
        want = {"front": self.tabs[name], "kind": self.kind(name), "colour": self.colour(name)}
        seen: dict[str, Any] = {}
        colour = "?"
        stop = time.monotonic() + ARRIVES
        agreed: float | None = None
        while time.monotonic() < stop:
            seen = self.app.eval(LOOK) or {}
            colour = named(self.read(*self.middle))
            fits = (
                isinstance(seen, dict)
                and seen.get("front") == want["front"]
                and seen.get("strip") == want["front"]
                and seen.get("shown") == [want["kind"]]
                and seen.get("overview") is None
                and not seen.get("style")
                and colour == want["colour"]
            )
            if not fits:
                agreed = None
            elif agreed is None:
                agreed = time.monotonic()
            elif time.monotonic() - agreed >= STAYS:
                return True
            time.sleep(0.05)
        front = self.name_of(seen.get("front"))
        whole = (
            front is not None
            and front != name
            and seen.get("strip") == seen.get("front")
            and seen.get("shown") == [self.kind(front)]
            and seen.get("overview") is None
            and colour == self.colour(front)
        )
        if whole and self.trail:
            self.unpressed.append(
                f"switch {step}, {how} to {name}: the press left {front} in front, strip, pane and screen alike;"
                f" right after the press the workspace had {self.trail} in front"
            )
            return False
        self.wrong.append(
            f"switch {step}, {how} to {name}: the workspace has {self.name_of(seen.get('front'))} in front,"
            f" the strip marks {self.name_of(seen.get('strip'))}, the pane has not hidden {seen.get('shown')}"
            f" and the screen shows {colour}, where {want['kind']} and {want['colour']} belong;"
            f" the pane holds {seen.get('held')}, overview {seen.get('overview')}, style {seen.get('style')}"
        )
        return False
def opened(app: App, url: str) -> dict[str, str]:
    left = app.eval(
        "for (const one of document.querySelectorAll('button')) if (one.textContent.trim() === 'Keep running') one.click();"
        " const ids = orden.workspace.tabs.map((tab) => tab.id); for (const id of ids) orden.workspace.close(id, false); return ids"
    )
    if app.until(f"return !orden.workspace.tabs.some((tab) => {json.dumps(left)}.includes(tab.id)) || null", 20) is not True:
        raise SystemExit(f"the tabs left by an earlier drive did not close: {left}")
    tabs: dict[str, str] = {}
    for name in ("note one", "note two"):
        tab = app.eval(f"orden.workspace.openBlank({json.dumps(name)}, {json.dumps('# ' + name + chr(10) + chr(10) + 'Words of ' + name + '.' + chr(10))}); return orden.workspace.activeTabId")
        if not isinstance(tab, str):
            raise SystemExit(f"{name} was not opened: {tab}")
        tabs[name] = tab
    left = shells_ended(app.eval)
    if left:
        raise SystemExit(f"the shells {left} left by an earlier drive did not end")
    shells = app.eval("return await orden.invoke('terminal_shells')", 20)
    offered = [one.get("id") for one in shells] if isinstance(shells, list) else []
    base = lambda one: str(one).replace("\\", "/").rsplit("/", 1)[-1].removesuffix(".exe").lower()
    shell = next((one for want in ("powershell", "pwsh", "bash", "zsh", "sh") for one in offered if base(one) == want), None)
    if shell is None:
        raise SystemExit(f"no shell to paint the terminal with among {offered}")
    tab = app.eval(
        "const ws = orden.workspace;"
        f" return ws.openUnsaved('terminal', JSON.stringify({{ shell: {json.dumps(shell)}, folder: ws.activeSpace.root, key: 'pane-front' }}), 'Shell').id"
    )
    if not isinstance(tab, str):
        raise SystemExit(f"the terminal was not opened: {tab}")
    tabs["terminal"] = tab
    if at_prompt(app.eval) is None:
        raise SystemExit(f"the shell never sat at its prompt: {json.dumps(app.eval(SHELL_ROWS))}")
    if app.until(TYPE.replace("TEXT", json.dumps(painting(shell) + chr(13))).replace("return !!field", "return field ? true : null"), 30) is not True:
        raise SystemExit("the terminal took no keys")
    if app.until(PAINTS, 20) is not True:
        raise SystemExit(f"the shell did not paint what was typed at its prompt: {json.dumps(app.eval(SHELL_ROWS))}")
    for name in PAGES:
        tab = app.eval(f"return orden.workspace.openPage({json.dumps(url + name)})", 20)
        if not isinstance(tab, str):
            raise SystemExit(f"the {name} tab was not opened: {tab}")
        tabs[name] = tab
        box(app, tab)
    return tabs
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--switches", type=int, default=120)
    parser.add_argument("--seed", type=int, default=2416)
    parser.add_argument("--stop-at", type=int, default=3, help="how many wrong switches end the drive")
def walk(app: Driven, args: argparse.Namespace) -> None:
    site = app.site(switch.page)
    app.start()
    tabs = opened(app, site.url)
    app.front()
    luck = random.Random(args.seed)
    drive = Drive(app, app.pid, tabs, luck)
    drive.placed()
    names = list(tabs)
    for name in names:
        drive.told(name)
        if not drive.settled(name, "told first", 0):
            raise SystemExit(
                f"the drive cannot tell the tabs apart: {drive.wrong[-1]};"
                f" the middle of the pane reads {drive.column()} from top to bottom and the terminal holds {json.dumps(app.eval(HELD))}"
            )
    print(f"tabs {tabs}; the middle of the pane is at {drive.middle}", flush=True)
    front = names[-1]
    for step in range(1, args.switches + 1):
        how = luck.choice(["told", "pressed", "pressed", "rested", "slipped", "keyed", "overview", "overview"])
        to = luck.choice([one for one in names if one != front])
        if step % 20 == 0:
            app.front()
        if how == "told":
            went = drive.told(to)
        elif how == "keyed":
            went = drive.keyed()
        elif how == "overview":
            how, went = drive.overview()
        else:
            went = drive.pressed(to, how)
        if went is None:
            print(f"switch {step}: {how} to {to} found nothing to act on, so it is told", flush=True)
            went = drive.told(to)
        before = len(drive.wrong) + len(drive.unpressed)
        if drive.settled(went, how, step):
            front = went
        else:
            front = drive.front() or went
            for one in (drive.wrong + drive.unpressed)[before:]:
                print(f"::error::{one}", flush=True)
            if len(drive.wrong) + len(drive.unpressed) >= args.stop_at:
                break
        time.sleep(luck.choice([0.0, 0.05, 0.2, 0.5]))
        if step % 20 == 0:
            bad = len(drive.wrong) + len(drive.unpressed)
            print(f"switch {step}: {how} to {went}, fine so far" if not bad else f"switch {step}: {bad} wrong", flush=True)
    app.wrong.extend(drive.wrong)
    app.wrong.extend(f"{one} (#2535: a press on a tab wins over a page's keyboard)" for one in drive.unpressed)
    said = app.eval("return (await orden.invoke('read_log')).split('\\n').filter((one) => / error /i.test(one) && !one.includes('ResizeObserver loop')).slice(-30)", 20)
    if isinstance(said, list) and said:
        print(f"the app's log: {json.dumps(said)[:6000]}", flush=True)
    left = shells_ended(app.eval)
    if left:
        app.wrong.append(f"the shells {left} did not end, so they would run on beside the drives after this one")
    if not app.wrong:
        print(f"the pane showed the tab in front after each of {args.switches} switches", flush=True)
if __name__ == "__main__":
    run(walk, asked)
