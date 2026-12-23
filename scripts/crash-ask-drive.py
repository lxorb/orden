#!/usr/bin/env python3
import subprocess
import sys
from pathlib import Path
from linux_app import APP, run
from native_app import press

OUT = Path(sys.argv[1])
failures = []
def fail(what):
    print(f"::error::{what}", flush=True)
    failures.append(what)
def waited(code, what, seconds=30):
    said = APP.until(code, seconds)
    if not said:
        fail(f"gave up waiting for {what}")
    return said
def shot(name):
    subprocess.run(["grim", str(OUT / f"{name}.png")], check=False)
ASKED = ".orden-screen.sheet[role=dialog]"
SHEET = f"document.querySelector('{ASKED}')"
KEPT = """(() => ({
  told: localStorage.getItem('orden:crash-reports-told'),
  reports: localStorage.getItem('orden:crash-reports'),
}))()"""
asked = waited(
    f"(() => {{ const s = {SHEET}; return s ? {{ words: s.innerText, ticked: s.querySelector('input.orden-checkbox')?.checked ?? null }} : null }})()",
    "the question about crash reports on the first start",
)
shot("asked")
print(f"asked: {asked}", flush=True)
if asked:
    if "crash reports" not in str(asked.get("words", "")).lower():
        fail(f"the first start's question is not about crash reports: {asked}")
    if asked.get("ticked") is not True:
        fail(f"sending crash reports is not offered ticked: {asked}")
    before = run(KEPT)
    if before != {"told": None, "reports": None}:
        fail(f"something was kept before the question was answered: {before}")
    press(APP, f"{ASKED} input.orden-checkbox", f"{SHEET}?.querySelector('input.orden-checkbox')?.checked === false")
    press(APP, f"{ASKED} button[data-lands]", f"!{SHEET}")
    kept = run(KEPT)
    print(f"answered without sending: {kept}", flush=True)
    if kept != {"told": "true", "reports": "false"}:
        fail(f"the answer was not kept: {kept}")
    run("window.__before = true; location.reload(); true")
    waited("!window.__before && document.readyState === 'complete' && !!document.querySelector('[data-pane]')", "the window loaded again", 30)
    again = APP.until(f"!!{SHEET}", 5)
    shot("again")
    if again:
        fail("the question came again once answered")
    else:
        print("loaded again: no question", flush=True)
if failures:
    sys.exit(1)
print("the first start asks about crash reports once, and keeps the answer", flush=True)
