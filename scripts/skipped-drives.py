import json
import os
import pathlib
import sys

results = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "apps/desktop/test/e2e/shots/results.json")
named = os.environ.get("ONLY", "").strip()
drives = json.loads(results.read_text(encoding="utf-8"))["drives"] if results.exists() else []
skipped = [one for one in drives if one["status"] == "skipped"]
lines = []
for one in skipped:
    where = ""
    if one["drive"].endswith("-phone.py"):
        app = one["drive"].removesuffix("-phone.py")
        where = f"; drive it with phone.yml: gh workflow run phone.yml --ref <branch> -f app={app}"
    lines.append(f"SKIP {one['drive']}: {one['note'] or 'skipped'}{where}")
for line in lines:
    print(line)
    print(f"::warning title=Drive skipped::{line}")
summary = os.environ.get("GITHUB_STEP_SUMMARY")
if summary and lines:
    with open(summary, "a", encoding="utf-8") as out:
        out.write("\n### Skipped, not passed\n\n" + "".join(f"- {line}\n" for line in lines))
if named and skipped:
    print(f"::error::{len(skipped)} of the drives asked for ({named}) did not run; a skip is not a pass")
    sys.exit(1)
print(f"{len(skipped)} skipped" if skipped else "nothing skipped")
