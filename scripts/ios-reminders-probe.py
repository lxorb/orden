import json
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

DAY = 86_400_000


def local(ms, zone):
    return datetime.fromtimestamp(ms / 1000, zone)


def check(report, name):
    zone = ZoneInfo(name)
    said = []
    if report.get("scheduled"):
        said.append(f"schedule failed: {report['scheduled']}")
    pending = report.get("pending") or {}
    if report.get("failed"):
        said.append(f"pending failed: {report['failed']}")
    if pending.get("zone") != name:
        said.append(f"the app ran in {pending.get('zone')}, not {name}, so the zone was not tried")
    planned = {one["id"]: one for one in report["planned"]["reminders"]}
    found = {one["id"]: one for one in pending.get("reminders", [])}
    now = report["now"]
    once = found.get("probe-once")
    if not once:
        said.append("the one-time reminder is not pending")
    elif once["at"] != planned["probe-once"]["at"] or once["repeats"] or once["snoozed"]:
        want = local(planned["probe-once"]["at"], zone)
        said.append(f"the one-time reminder fires at {local(once['at'], zone)}, not {want}")
    daily = found.get("probe-daily")
    if not daily:
        said.append("the daily reminder is not pending")
    else:
        want = local(planned["probe-daily"]["at"], zone).time()
        got = local(daily["at"], zone)
        if not daily["repeats"] or got.time() != want or not now < daily["at"] <= now + DAY + 3_600_000:
            said.append(f"the daily reminder next fires at {got}, not at {want} within a day")
    if "probe-past" in found:
        said.append("a reminder in the past was scheduled")
    if set(found) - set(planned):
        said.append(f"pending holds reminders nobody planned: {sorted(set(found) - set(planned))}")
    return said


if __name__ == "__main__":
    path, name = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as held:
        report = json.load(held)
    print(json.dumps(report, indent=1))
    said = check(report, name)
    for one in said:
        print(f"::error::{one}")
    if said:
        sys.exit(1)
    print(f"the iPhone's pending list holds both reminders at their times in {name}")
