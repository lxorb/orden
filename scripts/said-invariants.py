from __future__ import annotations
import argparse
import collections
import datetime
import json
import os
import pathlib
import re
import sys

HOMES = re.compile(r"(/home/|/Users/|[A-Za-z]:[\\/]Users[\\/])[^/\\\s]+", re.IGNORECASE)
MARKERS = {"running.json"}
TOKENS = re.compile(r"\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}|\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|xox[abpr]|AKIA|AIza)[-_A-Za-z0-9]{12,}")


def logs_of(identifier: str) -> pathlib.Path:
    home = pathlib.Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Logs" / identifier
    if os.name == "nt":
        return pathlib.Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / identifier / "logs"
    return pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / identifier / "logs"


def kept(folder: pathlib.Path) -> tuple[list[dict[str, object]], list[str]]:
    found: list[dict[str, object]] = []
    others: list[str] = []
    for path in sorted(folder.glob("*.json")):
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            others.append(path.name)
            continue
        if isinstance(report, dict) and isinstance(report.get("kind"), str):
            found.append(report)
        else:
            others.append(path.name)
    return sorted(found, key=lambda one: int(one.get("at") or 0)), others


def unnamed(text: str) -> str:
    return TOKENS.sub("<token>", HOMES.sub(r"\1~", text))


def plain(text: object) -> str:
    said = str(text or "")
    return unnamed(said.splitlines()[0] if said.strip() else "")[:160]


def at(report: dict[str, object]) -> str:
    when = datetime.datetime.fromtimestamp(int(report.get("at") or 0) / 1000, datetime.timezone.utc)
    return when.isoformat(timespec="seconds")


def main() -> int:
    asked = argparse.ArgumentParser()
    asked.add_argument("--identifier", required=True)
    folder = logs_of(asked.parse_args().identifier) / "crash-reports"
    if not folder.is_dir():
        print(f"::error::INVARIANTS unknown: there is no {unnamed(str(folder))}, so the app wrote no crash report folder", flush=True)
        return 1
    reports, markers = kept(folder)
    for name in markers:
        print(f"NOT A REPORT {name}", flush=True)
    strange = [name for name in markers if name not in MARKERS]
    broken = [one for one in reports if one.get("kind") == "invariant"]
    others = [one for one in reports if one.get("kind") != "invariant"]
    for report in others:
        print(f"REPORT {report.get('kind')} at {at(report)}: {plain(report.get('summary'))}", flush=True)
    for report in broken:
        print(f"INVARIANT {plain(report.get('summary'))} at {at(report)}", flush=True)
    print(f"INVARIANTS {len(broken)} among {len(reports)} reports in {unnamed(str(folder))}", flush=True)
    counted = collections.Counter(plain(one.get("summary")) for one in broken)
    for name, times in counted.items():
        first = next(at(one) for one in broken if plain(one.get("summary")) == name)
        print(f"::error::the app found an invariant broken: {name} ({times} times, first at {first})", flush=True)
    for name in strange:
        print(f"::error::{name} in the crash report folder is neither a report nor a marker the app is known to write there", flush=True)
    return 1 if broken or strange else 0


if __name__ == "__main__":
    sys.exit(main())
