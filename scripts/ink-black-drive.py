from __future__ import annotations
import argparse
import importlib
import json
import os
import pathlib
import signal
import subprocess
import sys
import time
import mss
import numpy
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from drive_scheme import clicked  # noqa: E402
from native_app import Driven, Hand, run, to_screen, waited  # noqa: E402

MOST_BLACK = 0.1
MOST_CHANGED = 0.005
GPU_BACK = "gpu: lost and back"
KINDS = {"pages": (".pages", "createPages"), "canvas": (".canvas", "createCanvas")}
INK = (
    "(() => { try { const d = JSON.parse(orden.workspace.active?.doc ?? '{}');"
    " return (d.ink ?? d.orden?.ink ?? []).length } catch { return -1 } })()"
)
def gpu_processes(app: int) -> list[int]:
    if sys.platform == "win32":
        listed = ["powershell", "-NoProfile", "-Command", 'Get-CimInstance Win32_Process | % { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }']
    else:
        listed = ["ps", "-axww", "-o", "pid=,ppid=,args="]
    said = subprocess.run(listed, capture_output=True, text=True, errors="replace", timeout=60, check=False).stdout
    rows = [row.split(None, 2) for row in said.splitlines()]
    above = {int(row[0]): int(row[1]) for row in rows if len(row) > 1 and row[0].isdigit() and row[1].isdigit()}
    def ours(pid: int) -> bool:
        for _ in range(8):
            if pid == app:
                return True
            pid = above.get(pid, 0)
        return False
    return [int(row[0]) for row in rows if len(row) > 2 and "--type=gpu-process" in row[2] and row[0].isdigit() and ours(int(row[0]))]
STILL = """
const at = () => { const r = [...document.querySelectorAll(%s)].find((one) => one.getClientRects().length)?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null }
const was = at()
await new Promise((go) => setTimeout(go, 250))
return was && JSON.stringify(was) === JSON.stringify(at()) ? was : null
"""
class Drive:
    def __init__(self, app: Driven, out: pathlib.Path) -> None:
        self.app, self.out, self.hand, self.screen = app, out, Hand(), to_screen(app)
        self.pens = importlib.import_module("pages-words-drive").Pointers() if sys.platform == "win32" else None
        self.killed = False
    def lost(self) -> list[str]:
        return [line for line in self.app.log()[0].read_text(encoding="utf-8", errors="replace").splitlines() if GPU_BACK in line]
    def region(self, box: dict[str, float]) -> dict[str, int]:
        left, top = self.screen(box["x"], box["y"])
        right, bottom = self.screen(box["x"] + box["width"], box["y"] + box["height"])
        return {"left": int(left), "top": int(top), "width": int(right - left), "height": int(bottom - top)}
    def grab(self, region: dict[str, int]) -> numpy.ndarray:
        with mss.mss() as grab:
            return numpy.asarray(grab.grab(region))[:, :, :3]
    def opened(self, kind: str, named: str) -> dict[str, float]:
        selector, make = KINDS[kind]
        self.app.eval(f"await orden.workspace.{make}(orden.workspace.activeSpace.root, {json.dumps(named)}); return true")
        box = self.app.until(STILL % json.dumps(selector), 30)
        if not isinstance(box, dict):
            raise SystemExit(f"{named}: the surface never opened: {box}")
        return box
    def drawn(self, scheme: str, kind: str) -> None:
        label = f"{kind} {scheme}"
        box = self.opened(kind, f"Ink {scheme}")
        clip = {"x": box["x"] + 8, "y": box["y"] + 60, "width": min(700, box["width"] - 16), "height": min(480, box["height"] - 80)}
        self.app.eval(
            f"[...document.querySelectorAll('{KINDS[kind][0]}')].find((one) => one.getClientRects().length).dispatchEvent(new KeyboardEvent('keydown', {{ key: 'd', code: 'KeyD', bubbles: true }}))"
        )
        time.sleep(0.4)
        region = self.region(clip)
        before = self.grab(region)
        ink = self.app.eval(INK)
        start = (clip["x"] + 120, clip["y"] + 120)
        self.hand.move(*self.screen(*start))
        time.sleep(0.1)
        self.hand.press(True)
        for step in range(1, 30):
            self.hand.move(*self.screen(start[0] + step * 8, start[1] + (step % 6) * 5))
            time.sleep(0.02)
        time.sleep(0.2)
        during = self.grab(region)
        self.hand.press(False)
        time.sleep(1.2)
        after = self.grab(region)
        self.latency(label, clip)
        more = self.app.until(f"({INK}) > {ink}", 4)
        held, left = turned(before, during), turned(before, after)
        print(
            f"{label}: backing "
            + json.dumps(self.app.eval(
                "(() => { const ink = [...document.querySelectorAll('.ink > .level > canvas')].find((one) => one.getClientRects().length)?.getContext('2d')?.getContextAttributes?.() ?? null;"
                " const gl = document.createElement('canvas').getContext('webgl');"
                " const info = gl?.getExtension('WEBGL_debug_renderer_info');"
                " return { ink, renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null } })()"
            )),
            flush=True,
        )
        print(f"{label}: ink {ink} -> {self.app.eval(INK)}; black while drawing {held:.1%}, after {left:.1%}", flush=True)
        if not more:
            self.app.wrong.append(f"{label}: the stroke left no ink")
        if held > MOST_BLACK or left > MOST_BLACK:
            for name, shot in (("before", before), ("during", during), ("after", after)):
                Image.fromarray(shot[:, :, ::-1]).save(self.out / f"black-{kind}-{scheme}-{name}.png")
            self.app.wrong.append(f"{label}: one stroke turned {max(held, left):.0%} of the surface black")
        if self.pens:
            self.penned(label, clip, region)
        if scheme == "light":
            self.gpu_killed(label, region)
    def penned(self, label: str, clip: dict[str, float], region: dict[str, int]) -> None:
        before, ink = self.grab(region), self.app.eval(INK)
        start = (clip["x"] + 120, clip["y"] + 220)
        down = 0x2 | 0x4 | 0x2000
        self.pens._send(3, self.screen(*start), 0x2 | 0x20000)
        self.pens._send(3, self.screen(*start), down | 0x10000)
        for step in range(1, 30):
            self.pens._send(3, self.screen(start[0] + step * 8, start[1] + (step % 6) * 5), down | 0x20000)
            time.sleep(0.02)
        during = self.grab(region)
        self.pens._send(3, self.screen(start[0] + 232, start[1]), 0x2 | 0x2000 | 0x40000)
        self.pens._send(3, self.screen(start[0] + 232, start[1]), 0x20000)
        more = self.app.until(f"({INK}) > {ink}", 4)
        black = max(turned(before, during), turned(before, self.grab(region)))
        print(f"{label}: a pen's stroke, ink {ink} -> {self.app.eval(INK)}; black {black:.1%}", flush=True)
        if not more:
            self.app.wrong.append(f"{label}: the pen's stroke left no ink")
        if black > MOST_BLACK:
            self.app.wrong.append(f"{label}: a pen's stroke turned {black:.0%} of the surface black")
    def gpu_killed(self, label: str, region: dict[str, int]) -> None:
        time.sleep(1)
        before = self.grab(region)
        gone, known = gpu_processes(self.app.pid), len(self.lost())
        for pid in gone:
            os.kill(pid, signal.SIGTERM if sys.platform == "win32" else signal.SIGKILL)
        def missing() -> float:
            return float((abs(before.astype(numpy.int16) - self.grab(region)).max(axis=2) > 24).mean())
        waited(lambda: not gone or len(self.lost()) > known, 10)
        time.sleep(1)
        waited(lambda: missing() <= MOST_CHANGED, 5)
        after, changed = self.grab(region), missing()
        drawn = float((abs(before.astype(numpy.int16) - before[2, 2]).max(axis=2) > 24).mean())
        print(f"{label}: GPU processes {gone} killed, now {gpu_processes(self.app.pid)}; {drawn:.1%} was drawn, {changed:.1%} changed", flush=True)
        for name, shot in (("before", before), ("after", after)):
            Image.fromarray(shot[:, :, ::-1]).save(self.out / f"gpu-{label.replace(' ', '-')}-{name}.png")
        self.killed |= bool(gone)
        if not gone and not sys.platform.startswith("linux"):
            self.app.wrong.append(f"{label}: no GPU process to kill")
        if changed > MOST_CHANGED:
            self.app.wrong.append(f"{label}: {changed:.1%} of the surface did not come back after the GPU process died")
    def latency(self, label: str, clip: dict[str, float]) -> None:
        start = (clip["x"] + 60, clip["y"] + clip["height"] - 100)
        self.hand.move(*self.screen(*start))
        time.sleep(0.1)
        self.hand.press(True)
        took: list[float] = []
        with mss.mss() as grab:
            for one in range(1, 13):
                at = (start[0] + one * 30, start[1])
                spot = self.region({"x": at[0] - 6, "y": at[1] - 6, "width": 12, "height": 12})
                was = numpy.asarray(grab.grab(spot))[:, :, :3].astype(numpy.float32)
                began = time.perf_counter()
                self.hand.move(*self.screen(*at))
                while time.perf_counter() - began < 0.5:
                    now = numpy.asarray(grab.grab(spot))[:, :, :3].astype(numpy.float32)
                    if abs(now - was).mean() > 6:
                        took.append((time.perf_counter() - began) * 1000)
                        break
                time.sleep(0.12)
        self.hand.press(False)
        took.sort()
        middle = took[len(took) // 2] if took else None
        print(f"latency {label}: median {middle if middle is None else round(middle, 1)} ms over {len(took)} of 12 moves; {[round(one) for one in took]}", flush=True)
def turned(before: numpy.ndarray, after: numpy.ndarray) -> float:
    if before.shape != after.shape:
        return 0.0
    was = (before < 20).all(axis=2)
    now = (after < 20).all(axis=2)
    return float((now & ~was).sum()) / max(1, now.size)
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    app.start()
    app.space("Ink")
    drive = Drive(app, args.out)
    for scheme in ("light", "dark"):
        clicked(app, scheme)
        for kind in KINDS:
            app.front()
            drive.drawn(scheme, kind)
    said = drive.lost()
    print("\n".join(said), flush=True)
    if drive.killed and not said:
        app.wrong.append("the app log says nothing of the lost GPU")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
