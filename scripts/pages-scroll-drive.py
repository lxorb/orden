from __future__ import annotations
import argparse
import importlib
import pathlib
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from native_app import Driven, middle, run, waited  # noqa: E402

TOP = "[...document.querySelectorAll('.pages')].find((one) => one.getClientRects().length)?.querySelector('.sheet')?.getBoundingClientRect().top ?? null"
RESTS = f"const at = () => {TOP}; const was = at(); await new Promise((go) => setTimeout(go, 250)); return was === at() ? was : null"
def moved(app: Driven, before: float) -> bool | None:
    now = app.eval(TOP)
    return (isinstance(now, (int, float)) and now < before - 100) or None
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    ink = importlib.import_module("ink-black-drive")
    app.start()
    app.space("Scroll")
    drive = ink.Drive(app, args.out)
    hand, box = drive.hand, drive.opened("pages", "Scroll")
    hand.click(*drive.screen(*middle(box)))
    time.sleep(0.5)
    app.eval("(() => { window.__wheels = 0; addEventListener('wheel', () => { window.__wheels += 1 }, { capture: true, passive: true }); return true })()")
    for label, notches in (("a wheel", -2), ("a wheel again", -2)):
        before = app.until(RESTS, 10)
        if not isinstance(before, (int, float)):
            raise SystemExit(f"{label}: the notebook never stood still: {before}")
        hand.wheel(notches)
        went = waited(lambda: moved(app, before), 5)
        after = app.until(RESTS, 10)
        print(f"{label}: the view went {before} -> {after}", flush=True)
        if app.eval("window.__wheels") == 0:
            print(f"::notice::{label}: no wheel event reached the app on this machine, so the scroll was not measured", flush=True)
            continue
        if not went:
            app.wrong.append(f"{label} did not scroll a notebook down ({before} -> {after})")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
