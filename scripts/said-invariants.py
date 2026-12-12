from __future__ import annotations
import argparse
import collections
import datetime
import json
import os
import pathlib
import re
import sys

HOMES = re.compile(r"(/home/|/Users/|[A-Za-z]:\\Users\\)[^/\\\s]+", re.IGNORECASE)
TOKENS = re.compile(r"\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}|\b(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|xox[abpr]|AKIA|AIza)[-_A-Za-z0-9]{12,}")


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
    reports = kept(folder)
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
    return 1 if broken else 0


if __name__ == "__main__":
    sys.exit(main())
