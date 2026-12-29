"""Prints the reports below $1, one line for each."""
import json
import pathlib
import sys

for file in sorted(pathlib.Path(sys.argv[1]).rglob("report.json")):
    one = json.loads(file.read_text())
    ran = {k: one[k]["error"] or f"{one[k]['frames']} frames {'/'.join(one[k]['colours'][:3])}, {one[k].get('audioBytes', 0)} bytes of sound"
           for k in ("clip", "gif", "mseClip", "webm")}
    print(f"\n{file.parent.name} (Electron {one.get('electron')}, {one['engine']})")
    for name, value in ran.items():
        print(f"  {name}: {value}")
    print(f"  decodeAudioData of AAC: {one['aac']['error'] or str(one['aac']['hertz']) + ' Hz'}")
    for player in one["decoders"]:
        print("  ", player)
