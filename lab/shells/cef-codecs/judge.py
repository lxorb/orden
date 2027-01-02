#!/usr/bin/env python3
"""judge.py <folder>...: prints each report of page/play.html; fails if the last is not all right."""
import json
import pathlib
import sys

good = False
for folder in map(pathlib.Path, sys.argv[1:]):
    file = folder / "report.json"
    print(f"\n{folder.name}")
    good = file.is_file()
    if not good:
        print("  no report: the page or the app is gone")
        continue
    report = json.loads(file.read_text())
    print(" ", report["engine"], report["platform"], report["can"], report.get("memory", ""))
    for name, one in report["results"].items():
        print("  ok  " if one["ok"] else "  BAD ", f"{name}: {one['text']}")
        good &= one["ok"]
    for decoder in sorted({json.dumps(d, sort_keys=True) for d in report["decoders"]}):
        print("    ", decoder)
sys.exit(not good)
