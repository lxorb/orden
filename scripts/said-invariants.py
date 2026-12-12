from __future__ import annotations
import argparse
import datetime
import json
import os
import pathlib
import sys


def logs_of(identifier: str) -> pathlib.Path:
    home = pathlib.Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Logs" / identifier
    if os.name == "nt":
        return pathlib.Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / identifier / "logs"
    return pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier / "logs"


def kept(folder: pathlib.Path) -> list[dict[str, object]]:
    found: list[dict[str, object]] = []
    for path in folder.glob("*.json"):
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(report, dict):
            found.append(report)
    return sorted(found, key=lambda one: int(one.get("at") or 0))


def main() -> int:
    asked = argparse.ArgumentParser()
    asked.add_argument("--identifier", required=True)
    folder = logs_of(asked.parse_args().identifier) / "crash-reports"
    if not folder.is_dir():
        print(f"INVARIANTS none: there is no {folder}", flush=True)
        return 0
    reports = kept(folder)
    broken = [one for one in reports if one.get("kind") == "invariant"]
    for report in broken:
        at = datetime.datetime.fromtimestamp(int(report.get("at") or 0) / 1000, datetime.timezone.utc)
        print(f"INVARIANT {report.get('summary', '')} at {at.isoformat(timespec='seconds')}", flush=True)
    print(f"INVARIANTS {len(broken)} among {len(reports)} reports in {folder}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
