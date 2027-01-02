from __future__ import annotations
import json
import sys
import time
from typing import Any
import psutil
from native_app import Driven, run, waited

PAGE = """<!doctype html><title>NAME</title><body style='margin:0;height:100vh;background:#00a0c8'><canvas id=c width=600 height=400></canvas><video id=v muted loop playsinline></video><script>
const c = document.getElementById('c').getContext('2d'); const v = document.getElementById('v')
let ticks = 0, frames = 0, pictures = 0
setInterval(() => ticks++, 20)
const draw = (at) => { frames++; c.fillStyle = `hsl(${at / 10 % 360} 80% 50%)`; c.fillRect(0, 0, 600, 400); requestAnimationFrame(draw) }
requestAnimationFrame(draw)
const shown = () => { pictures++; v.requestVideoFrameCallback?.(shown) }
const made = new MediaRecorder(document.getElementById('c').captureStream(30), { mimeType: 'video/webm' })
const parts = []
made.ondataavailable = (e) => parts.push(e.data)
made.onstop = () => { v.src = URL.createObjectURL(new Blob(parts)); v.requestVideoFrameCallback?.(shown); v.play().catch(() => {}) }
made.start(); setTimeout(() => made.stop(), 1500)
const tell = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, name: 'NAME', at: Date.now(), ticks, frames, pictures, paused: v.paused, seen: document.visibilityState, size: [innerWidth, innerHeight] }) }).catch(() => {})
setInterval(() => tell('count'), 2000)
setTimeout(() => tell('ready'), 2500)
</script>"""
COUNT = 10
LOOKS = 20


def tree(pid: int) -> list[Any]:
    top = psutil.Process(pid)
    return [top, *top.children(recursive=True)]


def kind_of(one: Any) -> str:
    try:
        words = one.cmdline()
    except psutil.Error:
        return "gone"
    return next((word.split("=", 1)[1] for word in words if word.startswith("--type=")), "app")


def load(pid: int) -> tuple[dict[int, tuple[str, float]], float]:
    used: dict[int, tuple[str, float]] = {}
    held = 0.0
    for one in tree(pid):
        try:
            spent = one.cpu_times()
            used[one.pid] = (kind_of(one), spent.user + spent.system)
            memory = one.memory_info()
            held += (getattr(one.memory_full_info(), "uss", None) if sys.platform == "linux" else getattr(memory, "private", None)) or memory.rss
        except psutil.Error:
            continue
    return used, held / 2**20


def walk(app: Driven, _: Any) -> None:
    def answer(asked: Any) -> Any:
        return 200, {}, PAGE.replace("NAME", asked.path.strip("/") or "x").encode()
    site = app.site(answer)
    app.start()
    names = [f"p{number}" for number in range(COUNT)]
    tabs = {}
    for name in names:
        since = len(site.said)
        tabs[name] = app.opened(site.url + name)
        if not waited(lambda: any(one["kind"] == "ready" and one["name"] == name for one in site.said[since:]), 40, 0.1):
            app.wrong.append(f"{name} never came")
    def counted() -> dict[str, Any]:
        since = len(site.said)
        waited(lambda: len({one["name"] for one in site.said[since:] if one["kind"] == "count"}) == COUNT, 10, 0.05)
        return {one["name"]: one for one in site.said[since:] if one["kind"] == "count"}
    for state in ("a page in front", "none in front", "none in front, frozen"):
        if state == "none in front":
            app.eval("orden.workspace.newTab(); return true")
        if state == "none in front, frozen":
            app.eval(f"for (const tab of {json.dumps(list(tabs.values()))}) orden.pages.freeze(tab); return true")
        time.sleep(15)
        first, (used, _held) = counted(), load(app.pid)
        began = time.monotonic()
        time.sleep(LOOKS)
        (later, held), last = load(app.pid), counted()
        took = time.monotonic() - began
        kinds: dict[str, float] = {}
        for pid, (kind, spent) in later.items():
            if pid in used:
                kinds[kind] = kinds.get(kind, 0) + (spent - used[pid][1]) / took * 100
        print("LOAD", state, json.dumps({"cpu %": {kind: round(one, 1) for kind, one in kinds.items()}, "all %": round(sum(kinds.values()), 1), "MiB": round(held), "processes": len(later)}), flush=True)
        for name in names:
            one, two = first.get(name), last.get(name)
            if not one or not two:
                print("PAGE", state, name, "said nothing", flush=True)
                continue
            gone = (two["at"] - one["at"]) / 1000
            print("PAGE", state, name, two["seen"], two["size"], "paused" if two["paused"] else "plays", *(f"{kind} {(two[kind] - one[kind]) / gone:.1f}/s" for kind in ("ticks", "frames", "pictures")), flush=True)


if __name__ == "__main__":
    sys.exit(run(walk))
