import json
import os
import pathlib
import sys

tables = [pathlib.Path(one) for one in sys.argv[1:]] or [pathlib.Path("apps/desktop/test/e2e/shots/results.json")]
written = [one for one in tables if one.exists()]
failed = []
for results in written:
    drives = json.loads(results.read_text(encoding="utf-8"))["drives"]
    system = next((f" on {name}" for name in ("macos", "windows") if f"-{name}" in results.parent.name), "")
    failed += [one["drive"] + system for one in drives if one["status"] not in ("pass", "known", "skipped")]
steps = json.loads(os.environ.get("STEPS") or "{}")
failed += [f"scripts/{name}.py" for name, step in steps.items() if (name.endswith("-e2e") or name.endswith("-drive")) and step.get("outcome") == "failure"]
suites = pathlib.Path("suites/failed.txt")
if suites.exists():
    failed += [f"the {name} suite" for name in suites.read_text(encoding="utf-8").split() if name]
elif steps.get("suites", {}).get("outcome") == "failure":
    failed.append("scripts/windows-suite.py, which wrote no results")
if not failed and steps.get("run-all", {}).get("outcome") == "failure":
    failed.append("run-all, which wrote no results")
if not failed and not written and not steps:
    failed.append("the drives wrote no results")
print("names=" + ", ".join(failed))
