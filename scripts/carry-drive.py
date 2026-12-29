#!/usr/bin/env python3
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from carry_page import NOTE, PANE, TITLES, WORDS, field_of, heard, into_field, put_note, row_box, wrong_drop, zone_of
from linux_app import run, until
from sway_app import carried, window_at

OUT, APP = Path(sys.argv[1]), sys.argv[2]
CARRIED = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / os.environ.get("DRIVEN_ID", "so.orden.Orden") / "carried"
POINTER = OUT / "pointer.fifo"
URL = "http://127.0.0.1:8765/carry.html"
def tell(*lines):
    with open(POINTER, "w") as pointer:
        pointer.write("".join(line + "\n" for line in lines))
def screen(css):
    x, y = window_at(APP)
    scale = run("devicePixelRatio") or 1
    return x + css[0] * scale, y + css[1] * scale
def dragged(start, end):
    a, b = screen(start), screen(end)
    tell(f"move {a[0]} {a[1]}")
    time.sleep(0.3)
    tell("press")
    time.sleep(0.3)
    steps = 24
    for step in range(1, steps + 1):
        tell(f"move {a[0] + (b[0] - a[0]) * step / steps} {a[1] + (b[1] - a[1]) * step / steps}")
        time.sleep(0.05)
    time.sleep(0.8)
    tell("release")
    time.sleep(1.5)
def middle(box):
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def shoot(name):
    subprocess.run(["grim", str(OUT / f"carry-{name}.png")], check=False)
failures = []
def fail(what):
    print(f"::error::{what}", flush=True)
    failures.append(what)
carried(APP)
time.sleep(2)
root = until("orden.workspace.activeSpace && orden.workspace.activeSpace.root", 30)
if not root:
    sys.exit("::error::no space is open")
note = put_note(run, root)
if not isinstance(note, str):
    sys.exit(f"::error::the app put no note in the space: {note}")
if not until(f"void orden.workspace.loadTree(), !!orden.workspace.entryAt({json.dumps(note)})", 30):
    sys.exit("::error::the file list never showed the note put in the space")
run(f"orden.workspace.openPage({json.dumps(URL)}); true")
if not until(f"({TITLES}) !== ''", 40):
    sys.exit("::error::the page never loaded")
time.sleep(2)
run("(document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), true)")
pane = until(PANE, 30)
row = until(row_box(note), 30)
if not isinstance(pane, dict) or not isinstance(row, dict):
    sys.exit(f"::error::no page or no row to drag: page {pane}, row {row}")
print(f"carry: the row at {row}, the page at {pane}", flush=True)
shoot("before")
dragged(middle(row), zone_of(pane))
said = heard(until(TITLES, 10))
shoot("dropped")
print(f"carry: the page heard {said}", flush=True)
for one in wrong_drop(said):
    fail(one)
if said.get("trusted") is not True:
    fail(f"the page's drop was not the engine's own: {said.get('trusted')}")
kept = sorted(CARRIED.glob("*/*")) if CARRIED.is_dir() else []
print(f"carry: carried files kept for the page: {[str(one) for one in kept]}", flush=True)
if not any(one.name == NOTE for one in kept):
    fail(f"no carried copy of the note is kept for the page to read in {CARRIED}")
dragged(middle(row), field_of(pane))
said = heard(until(TITLES, 10))
shoot("field")
print(f"carry: a field that takes words only got {into_field(said)}", flush=True)
if WORDS.strip() not in str(said.get("field") or ""):
    print("::warning::a field with no drop of its own was not given the note's words", flush=True)
before = sorted(CARRIED.glob("*")) if CARRIED.is_dir() else []
dragged(middle(row), (row["x"] + row["width"] * 0.8, row["y"] + row["height"] / 2))
after = sorted(CARRIED.glob("*")) if CARRIED.is_dir() else []
print(f"carry: carried folders before a drag let go of on the list {len(before)}, after {len(after)}", flush=True)
if len(after) > len(before):
    fail("a drag no page took left its carried files behind")
(OUT / "carry.json").write_text(json.dumps({"failures": failures}, indent=1))
sys.exit(1 if failures else 0)
