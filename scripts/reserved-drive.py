#!/usr/bin/env python3
import json
import os
import sys
import time
from pathlib import Path
import linux_app
from native_app import taken

OUT = Path(sys.argv[1])
def run(code):
    return linux_app.run(code, 20)
def until(code, seconds=20):
    for _ in range(seconds * 4):
        said = run(code)
        if said:
            return said
        time.sleep(0.25)
    return None
SAID = ".then(() => 'done', (error) => 'refused: ' + error)"
def command(name, args):
    return run(f"orden.invoke({json.dumps(name)}, {json.dumps(args)}){SAID}")
def write(path, words, **more):
    return run(taken("write_note", json.dumps({"path": str(path), "content": words, "was": "none", **more})) + SAID)
def there(path):
    return run(f"orden.invoke('path_exists', {{ path: {json.dumps(str(path))} }})") is True
def text_of(path):
    return run(f"orden.invoke('read_note', {{ path: {json.dumps(str(path))} }}).catch(() => null)")
root = until("orden.workspace.activeSpace && orden.workspace.activeSpace.root")
if not root:
    sys.exit("::error::no space is open")
folder = Path(root)
plan = folder / "Plan.md"
arrived = folder / "aux.md"
for path, words in ((plan, "# Plan\n"), (arrived, "came from elsewhere\n")):
    put = write(path, words, arrived=True)
    if put != "done":
        sys.exit(f"::error::the app put no {path.name} in the space: {put}")
print(f"reserved: a note and one called aux.md put in {root}")
disk = until(f"orden.working({json.dumps(root)})")
if not disk:
    sys.exit("::error::the space has no working folder on the disk")
disk = Path(disk)
print(f"reserved: the space meets the disk at {disk}")
DEVICES = {"CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"} | {f"{kind}{n}" for kind in ("COM", "LPT") for n in "0123456789¹²³"}
def device(name):
    return name.split(".")[0].rstrip(" ").upper() in DEVICES
def on_disk(name):
    return chr(ord(name[0]) + 0xFEE0) + name[1:] if device(name) else name
failures = []
def kept(what, said, made, words=None):
    said = said or ""
    print(f"reserved: {what}: {said}")
    if said != "done":
        failures.append(f"{what} was refused, though a note's name may be a device's: {said!r}")
    if not there(made):
        failures.append(f"{what} left no {made.name} in the space")
    if words is not None and text_of(made) != words:
        failures.append(f"{what} reads {text_of(made)!r}, not {words!r}")
kept("renamed to nul.md", command("rename_note", {"from": str(plan), "to": str(folder / "nul.md")}), folder / "nul.md", "# Plan\n")
kept("renamed on to 'CON .md'", command("rename_note", {"from": str(folder / "nul.md"), "to": str(folder / "CON .md")}), folder / "CON .md", "# Plan\n")
kept("a folder made called COM¹", command("create_folder", {"path": str(folder / "COM¹")}), folder / "COM¹")
kept("a note first written as lpt1.md", write(folder / "lpt1.md", "x"), folder / "lpt1.md", "x")
kept("copied to conin$.md", command("copy_path", {"from": str(folder / "CON .md"), "to": str(folder / "conin$.md")}), folder / "conin$.md", "# Plan\n")
if there(folder / "nul.md") or there(plan):
    failures.append("a note renamed twice still holds a name it left")
saved = run("orden.workspace.noteFrom('# NUL\\n\\nwords', orden.workspace.activeSpace.root).then((path) => path)")
print(f"reserved: a note made from words headed NUL is saved as {Path(saved).name if saved else saved!r}")
if not saved or not there(Path(saved)):
    failures.append(f"a note headed NUL was not saved: {saved!r}")
names = ["CON .md", "COM¹", "lpt1.md", "conin$.md"] + ([Path(saved).name] if saved else [])
for name in names:
    for _ in range(80):
        if (disk / on_disk(name)).exists():
            break
        time.sleep(0.25)
    print(f"reserved: {name!r} is {on_disk(name)!r} on the disk: {(disk / on_disk(name)).exists()}")
    if not (disk / on_disk(name)).exists():
        failures.append(f"{name!r} never reached the disk as {on_disk(name)!r}")
spaces = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / linux_app.CONFIG.name / "Spaces"
for top in {disk, spaces}:
    for path in top.rglob("*") if top.exists() else []:
        if device(path.name):
            failures.append(f"the disk holds {path} under a device's name")
at = f"path: {json.dumps(str(arrived))}"
again = taken("write_note", f"{{ {at}, content: 'still written\\n', was }}")
words = run(f"orden.invoke('look_note', {{ {at} }}).then((was) => {again}){SAID}")
command("create_folder", {"path": str(folder / "Kept")})
moved = command("rename_note", {"from": str(arrived), "to": str(folder / "Kept" / "aux.md")})
reads = text_of(folder / "Kept" / "aux.md")
print(f"reserved: the note that came as aux.md: written {words}, moved {moved}, reads {reads!r}")
if words != "done" or moved != "done" or reads != "still written\n":
    failures.append("a note that already had such a name was not written and moved as ever")
for failure in failures:
    print(f"::error::reserved: {failure}")
sys.exit(1 if failures else 0)
