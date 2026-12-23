import argparse
import json
import os
import pathlib
import platform
import shutil
import statistics
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[4]
APP = ROOT / "apps" / "desktop"
sys.path.insert(0, str(ROOT / "scripts"))
from native_app import endpoint  # noqa: E402
from probe_app import close_app, family, main_window, parents, run_probe  # noqa: E402
IDENTIFIER = "so.orden.Orden.launch"
EXE = APP / "src-tauri" / "target" / "release" / "orden.exe"
PATIENCE = 45
PEEK = 0.002
SHOWN = "window shown, as Windows reports it"
LAST = "window: launch order finished"
OPENED = "note-0000.md"
PHASES = [
    (SHOWN, "window shown"),
    ("window: page requested", "webview up, page requested"),
    ("window: modules evaluated", "modules evaluated"),
    ("window: shell painted", "shell painted"),
    ("window: tree read", "tree read"),
    ("window: first frame painted", "first frame"),
    ("window: active tab painted", "note painted"),
    (LAST, "launch order finished"),
]
def say(words: str) -> None:
    print(f"  {words}", flush=True)
def roaming(identifier: str) -> pathlib.Path:
    return pathlib.Path(os.environ["APPDATA"]) / identifier
def local(identifier: str) -> pathlib.Path:
    return pathlib.Path(os.environ["LOCALAPPDATA"]) / identifier
def wipe(identifier: str) -> None:
    if ".launch" not in identifier and ".probe." not in identifier:
        raise SystemExit(f"{identifier} is not a launch probe's identifier; nothing is wiped")
    for folder in (roaming(identifier), local(identifier)):
        for _ in range(20):
            shutil.rmtree(folder, ignore_errors=True)
            if not folder.exists():
                break
            time.sleep(0.25)
def trace_file(identifier: str) -> pathlib.Path:
    return local(identifier) / "logs" / "startup-trace.log"
def load() -> str:
    asked = "(Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average"
    answer = subprocess.run(
        ["powershell", "-NoProfile", "-Command", asked], capture_output=True, text=True, check=False
    )
    return f"load {answer.stdout.strip() or '?'}%"
def machine() -> str:
    return f"{platform.processor() or platform.machine()}, {os.cpu_count() or 0} threads, Windows {platform.version()}"
def corpus(kind: str, into: pathlib.Path) -> None:
    space = into / ("Big" if kind == "big" else "Notes")
    space.mkdir(parents=True, exist_ok=True)
    if kind != "big":
        return
    for at in range(5000):
        (space / f"note-{at:04d}.md").write_text(note(at), encoding="utf-8")
def note(at: int) -> str:
    tag = ["#wind", "#ink", "#paper", "#kestrel", "#plan"][at % 5]
    head = (
        f"---\nicon: rocket\nicon-color: violet\naliases:\n  - note {at} elsewhere\n---\n\n# Note {at}\n\n"
        f"{tag} and a line about the wind, written on the {at}th of the month.\n\nFiled under marker-{at:04d}.\n\n"
        f"See [[note-{(at + 7) % 5000:04d}]] and [the plan](Work/Q3/plan.md).\n\n"
        "- [ ] Pressure on the pen\n- [x] Slides out of a note\n\n"
    )
    part = (
        "## What went in, {}\n\nThe wind was steady all week, and the ink took its time. What the pen leaves\n"
        "behind on paper is the only part of this anybody reads twice.\n\n"
    )
    return head + "".join(part.format(one) for one in range((4000 - len(head)) // len(part) + 1))
def last_line(path: pathlib.Path) -> dict | None:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    lines = [one for one in text.splitlines() if one.startswith("{")]
    return json.loads(lines[-1]) if lines else None
def launched(
    exe: pathlib.Path,
    identifier: str,
    spaces: pathlib.Path,
    *,
    cold: bool,
    then=None,
) -> dict:
    if cold:
        wipe(identifier)
    trace = trace_file(identifier)
    if trace.exists():
        trace.unlink()
    environment = {
        **os.environ,
        "ORDEN_TRACE_STARTUP": "1",
        "ORDEN_SPACES_DIR": str(spaces),
    }
    begun = time.perf_counter()
    app = run_probe(exe, env=environment, quiet=True)
    shown: float | None = None
    read: dict | None = None
    pids = {app.pid}
    try:
        until = begun + PATIENCE
        while time.perf_counter() < until:
            if app.poll() is not None:
                raise SystemExit(
                    f"the app ended by itself after {time.perf_counter() - begun:.1f} s, "
                    "before the launch order finished: another build holds this identifier's lock?"
                )
            if shown is None and main_window(app.pid):
                shown = (time.perf_counter() - begun) * 1000
            if shown is not None:
                read = last_line(trace)
                if read and any(one["step"] == LAST for one in read["steps"]):
                    break
            time.sleep(PEEK if shown is None else 0.1)
        else:
            read = last_line(trace)
            reached = read["steps"][-1]["step"] if read and read["steps"] else "none"
            raise SystemExit(
                f"no line with '{LAST}' in {trace} after {PATIENCE} s: "
                f"window {f'shown at {shown:.0f} ms' if shown is not None else 'never shown'}, "
                f"trace {'there' if trace.exists() else 'never written'}, its last step {reached}"
            )
        pids |= family(app.pid)
        if then is not None:
            read = then(app, read) or read
    finally:
        if not close_app(app, seconds=20):
            app.kill()
            app.wait(timeout=30)
        settled(pids)
    if shown is not None:
        read["steps"].append({"step": SHOWN, "at": shown})
    return read
def settled(pids: set[int], patience: float = 30) -> None:
    until = time.monotonic() + patience
    while pids & parents().keys() and time.monotonic() < until:
        time.sleep(0.2)
def opened_note(identifier: str):
    def run(app, read: dict) -> dict:
        answer = endpoint(roaming(identifier), app.pid, seconds=20).answer("", 30, "open", {"path": f"Big/{OPENED}"})
        if not answer.get("ok"):
            say(f"the note would not open: {answer.get('error')}")
        time.sleep(3)
        return read
    return run
def table(runs: list[dict], what: str) -> dict[str, float]:
    names: list[str] = []
    for run in runs:
        for step in run["steps"]:
            if step["step"] not in names:
                names.append(step["step"])
    rows = []
    for name in names:
        steps = [one for run in runs for one in run["steps"] if one["step"] == name]
        spent = [one["cpu"] for one in steps if "cpu" in one]
        rows.append((statistics.median(one["at"] for one in steps), name, statistics.median(spent) if spent else None))
    rows.sort(key=lambda row: row[:2])
    print()
    print(f"{what}, median of {len(runs)}:")
    print(f"  {'step':52} {'at':>9} {'since':>9} {'cpu':>9}")
    last = 0.0
    for middle, name, cpu in rows:
        print(f"  {name[:52]:52} {middle:9.1f} {middle - last:9.1f} " + (f"{cpu:9.1f}" if cpu is not None else ""))
        last = middle
    return {name: middle for middle, name, _cpu in rows}
def phases(medians: dict[str, float]) -> list[str]:
    return [
        f"{label} {medians[name]:.0f}" if name in medians else f"{label} -" for name, label in PHASES
    ]
def main() -> int:
    if sys.platform != "win32":
        print("this drive launches a Windows build")
        return 0
    ask = argparse.ArgumentParser(
        description="times the launches of a release build, cold and warm, on an empty and on a big space"
    )
    ask.add_argument("--exe", type=pathlib.Path, default=pathlib.Path(os.environ.get("ORDEN_PROBE_EXE") or EXE))
    ask.add_argument("--identifier", default=os.environ.get("ORDEN_PROBE_IDENTIFIER") or IDENTIFIER)
    ask.add_argument("--runs", type=int, default=7, help="launches per row, cold and warm")
    ask.add_argument("--corpus", default="both", choices=["empty", "big", "both"])
    ask.add_argument("--only", choices=["cold", "warm"], help="one half of the table")
    ask.add_argument("--json", type=pathlib.Path, help="every launch's line, written here")
    told = ask.parse_args()
    if not told.exe.exists():
        raise SystemExit(f"no probe build at {told.exe}")
    print(f"machine: {machine()}")
    kept: dict[str, list[dict]] = {}
    summary: list[str] = []
    corpora = ["empty", "big"] if told.corpus == "both" else [told.corpus]
    with tempfile.TemporaryDirectory(prefix="orden-launch-") as scratch:
        for kind in corpora:
            spaces = pathlib.Path(scratch) / kind
            corpus(kind, spaces)
            for half in ("cold", "warm"):
                if told.only not in (None, half):
                    continue
                if half == "warm":
                    primed = opened_note(told.identifier) if kind == "big" else None
                    launched(told.exe, told.identifier, spaces, cold=told.only == "warm", then=primed)
                before, runs = load(), []
                for at in range(told.runs):
                    runs.append(launched(told.exe, told.identifier, spaces, cold=half == "cold"))
                    say(f"{half} {kind} {at + 1} of {told.runs}: read")
                if runs:
                    kept[f"{half} {kind}"] = runs
                    medians = table(runs, f"{half}, {kind} ({before} before, {load()} after)")
                    summary.append(f"{half} {kind}: " + ", ".join(phases(medians)))
    print()
    for line in summary:
        print(line)
    if told.json:
        told.json.write_text(json.dumps(kept, indent=1), encoding="utf-8")
    return 0
raise SystemExit(main())
