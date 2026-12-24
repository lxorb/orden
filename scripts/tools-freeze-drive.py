from __future__ import annotations
import argparse
import ctypes
import json
import sys
import threading
import time
from ctypes import wintypes
from native_app import SHELL_ROWS, App, Driven, at_prompt, paced, run, shells_ended, waited
from probe_app import main_window, sized, user32

def answers(hwnd: int) -> tuple[bool, float]:
    began = time.perf_counter()
    got = user32.SendMessageTimeoutW(wintypes.HWND(hwnd), 0, 0, 0, 0x3, 1000, ctypes.byref(ctypes.c_size_t()))
    return bool(got), (time.perf_counter() - began) * 1000
def terminal(app: App, shell: str, label: str, key: str) -> str:
    return str(app.eval(
        "const ws = orden.workspace; const root = ws.activeSpace ? ws.activeSpace.root : null;"
        f" ws.openUnsaved('terminal', JSON.stringify({{ shell: {json.dumps(shell)}, folder: root, key: {json.dumps(key)} }}), {json.dumps(label)});"
        " return ws.activeTabId"
    ))
def typed(app: App, words: str) -> None:
    app.eval(
        "const field = document.querySelector('.xterm-helper-textarea');"
        f" field.dispatchEvent(new InputEvent('input', {{ data: {json.dumps(words)}, inputType: 'insertText', bubbles: true }})); return true"
    )
class Watch:
    def __init__(self, hwnd: int, app: App) -> None:
        self.hwnd = hwnd
        self.app = app
        self.phase = "launch"
        self.pumps: list[tuple[str, bool, float, bool]] = []
        self.beats: list[tuple[str, bool, float]] = []
        self.going = True
    def start(self) -> None:
        threading.Thread(target=self.pump, daemon=True).start()
        threading.Thread(target=self.beat, daemon=True).start()
    def pump(self) -> None:
        while self.going:
            answered, cost = answers(self.hwnd)
            hung = bool(user32.IsHungAppWindow(self.hwnd))
            self.pumps.append((self.phase, answered, cost, hung))
            time.sleep(0.25)
    def beat(self) -> None:
        while self.going:
            began = time.perf_counter()
            said = self.app.answer("", 10, "window", {})
            cost = (time.perf_counter() - began) * 1000
            self.beats.append((self.phase, said.get("ok") is True, cost))
            time.sleep(1.0)
    def longest_hang(self, phase: str) -> float:
        longest = 0.0
        run = 0.0
        for one, answered, cost, hung in self.pumps:
            if one != phase:
                continue
            if not answered or hung:
                run += 0.25 + cost / 1000
                longest = max(longest, run)
            else:
                run = 0.0
        return longest
    def report(self, phase: str) -> tuple[float, float, int]:
        pump = max((cost for one, _, cost, _ in self.pumps if one == phase), default=0.0)
        beat = max((cost for one, _, cost in self.beats if one == phase), default=0.0)
        missed = sum(1 for one, ok, _ in self.beats if one == phase and not ok)
        return pump, beat, missed
def asked(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--most", type=float, default=3.0)
def walk(app: Driven, args: argparse.Namespace) -> None:
    if sys.platform != "win32":
        raise SystemExit("this drive is Windows only")
    user32.SendMessageTimeoutW.restype = ctypes.c_ssize_t
    app.start()
    app.space("Tools probe")
    app.eval("localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-explorer'])); return true")
    app.reload()
    hwnd = waited(lambda: main_window(app.pid) or None, 120)
    if not hwnd:
        raise SystemExit("the window never appeared")
    if left := shells_ended(app.eval):
        raise SystemExit(f"the shells {left} left by an earlier drive did not end")
    watch = Watch(hwnd, app)
    phases: list[str] = []
    watch.start()
    def phase(name: str) -> None:
        watch.phase = name
        phases.append(name)
        print(f"-- {name}", flush=True)
    phase("open")
    shells = ["cmd", "cmd", "cmd", "cmd", "powershell", "powershell"]
    opened = [terminal(app, shell, f"T{at}", f"probe-t{at}") for at, shell in enumerate(shells)]
    for tab in opened:
        app.eval(f"orden.workspace.activeTabId = {json.dumps(tab)}; return true")
        if at_prompt(app.eval) is None:
            raise SystemExit(f"the shell of {tab} never sat at its prompt: {json.dumps(app.eval(SHELL_ROWS))}")
    phase("flood")
    flood = (
        "(async () => { const ts = orden.workspace.tabs.filter((one) => one.kind === 'terminal');"
        " for (const one of ts) { orden.workspace.activeTabId = one.id;"
        " await new Promise((r) => setTimeout(r, 300));"
        " const field = document.querySelector('.xterm-helper-textarea');"
        " field && field.dispatchEvent(new InputEvent('input', { data: 'dir /s C:\\\\Windows\\\\System32\\r', inputType: 'insertText', bubbles: true })); }"
        " return ts.length })()"
    )
    print("flooding", app.eval(flood), flush=True)
    for _ in paced(40, 0.25):
        typed(app, "x")
    time.sleep(5)
    phase("paste")
    terminal(app, "cmd", "Paste", "probe-paste")
    if at_prompt(app.eval) is None:
        raise SystemExit(f"the shell to paste into never sat at its prompt: {json.dumps(app.eval(SHELL_ROWS))}")
    typed(app, "timeout /t 120\r")
    time.sleep(1)
    big = "echo " + ("y" * 120) + "\r"
    paste = (
        "(() => { const field = document.querySelector('.xterm-helper-textarea');"
        " const event = new Event('paste', { bubbles: true, cancelable: true });"
        f" const words = {json.dumps(big)}.repeat(16000);"
        " Object.defineProperty(event, 'clipboardData', { value: { getData: (t) => t === 'text/plain' ? words : '', files: [] } });"
        " field.dispatchEvent(event); return words.length })()"
    )
    print("pasted", app.eval(paste), flush=True)
    time.sleep(4)
    app.eval("(() => { const b = [...document.querySelectorAll('button')].find((one) => /paste/i.test(one.textContent)); b && b.click(); return !!b })()")
    time.sleep(15)
    phase("ask")
    ask = (
        "(async () => { const inv = window.__TAURI_INTERNALS__.invoke;"
        " const ids = orden.workspace.tabs.filter((one) => one.kind === 'terminal').map((one) => JSON.parse(one.doc || '{}').key).filter(Boolean);"
        " let n = 0; const until = Date.now() + 15000;"
        " while (Date.now() < until) { await Promise.all(ids.flatMap((id) => [inv('pty_busy', { id }).catch(() => 0), inv('pty_program', { id }).catch(() => 0), inv('pty_folder', { id }).catch(() => 0), inv('pty_write', { id, data: '', binary: false }).catch(() => 0)])); n++ }"
        " return n })()"
    )
    print("asked", app.eval(ask), flush=True)
    phase("resize")
    resize = (
        "(async () => { const ids = orden.workspace.tabs.filter((one) => one.kind === 'terminal').map((one) => JSON.parse(one.doc || '{}').key).filter(Boolean);"
        " const inv = window.__TAURI_INTERNALS__.invoke;"
        " for (let i = 0; i < 40; i++) { await Promise.all(ids.map((id) => inv('pty_resize', { id, cols: 40 + (i % 2) * 120, rows: 10 + (i % 2) * 40 }).catch(() => 0))); await new Promise((r) => setTimeout(r, 100)) }"
        " return ids.length })()"
    )
    print("resized", app.eval(resize), flush=True)
    for at in paced(10, 0.4):
        sized(hwnd, 500 + (at % 2) * 900, 400 + (at % 2) * 500)
    phase("churn")
    for at in range(20):
        terminal(app, "cmd", f"C{at}", f"probe-c{at}")
    time.sleep(3)
    close_all = (
        "(() => { const ws = orden.workspace; const ts = ws.tabs.filter((one) => one.kind === 'terminal');"
        " for (const one of ts) ws.close(one.id); return ts.length })()"
    )
    print("closed", app.eval(close_all), flush=True)
    time.sleep(8)
    phase("explorer")
    explorer = (
        "(() => { const ws = orden.workspace;"
        " ws.openUnsaved('explorer', JSON.stringify({ folder: 'C:\\\\Windows\\\\System32', back: [], ahead: [] }), 'System32');"
        " return ws.activeTabId })()"
    )
    print("explorer", app.eval(explorer), flush=True)
    time.sleep(10)
    for key in ["2", "3", "1", "2", "3", "1"]:
        app.eval(
            "(() => { const press = new KeyboardEvent('keydown', { key: "
            + json.dumps(key)
            + ", ctrlKey: true, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(press); return true })()"
        )
        time.sleep(1.5)
    time.sleep(10)
    phase("columns")
    app.eval(
        "(() => { const press = new KeyboardEvent('keydown', { key: '3', ctrlKey: true, bubbles: true, cancelable: true });"
        " document.activeElement.dispatchEvent(press); return true })()"
    )
    time.sleep(3)
    scroll = (
        "(async () => { const out = [];"
        " for (const column of document.querySelectorAll('.explorer .column')) {"
        " for (let at = 1; at <= 30; at++) { column.scrollTop = (column.scrollHeight - column.clientHeight) * at / 30;"
        " await new Promise((done) => requestAnimationFrame(() => done())) }"
        " await new Promise((done) => setTimeout(done, 300));"
        " const box = column.getBoundingClientRect();"
        " const shown = [...column.querySelectorAll('li')].filter((one) => { const r = one.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom }).length;"
        " out.push([column.scrollHeight > column.clientHeight + 1, shown]) }"
        " return out })()"
    )
    scrolled = app.eval(scroll)
    print("columns", scrolled, flush=True)
    if not isinstance(scrolled, list) or not scrolled:
        app.wrong.append("the columns were never shown")
    else:
        if any(long and shown == 0 for long, shown in scrolled):
            app.wrong.append("a column scrolled to its end shows no rows")
    time.sleep(3)
    watch.going = False
    time.sleep(1.5)
    left = shells_ended(app.eval)
    if left:
        app.wrong.append(f"the shells {left} did not end, so they would run on beside the drives after this one")
    worst = 0.0
    for name in phases:
        pump, beat, missed = watch.report(name)
        hang = watch.longest_hang(name)
        worst = max(worst, hang)
        print(f"{name:9} pump worst {pump:7.0f} ms  page worst {beat:7.0f} ms  page missed {missed}  hung {hang:5.1f} s")
        if hang > args.most or missed > 0:
            app.wrong.append(f"{name}: the window hung for {hang:.1f} s, its page missed {missed} answers")
    print(f"longest hang {worst:.1f} s")
if __name__ == "__main__":
    run(walk, asked)
