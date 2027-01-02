from __future__ import annotations
import importlib
import json
import os
import re
import statistics
import sys
import time
from typing import Any
from native_app import Driven, box, free_port, middle, run, to_screen, waited

switch = importlib.import_module("web-switch-drive")
ID = re.compile(r"LocalSurfaceId\((\d+), (\d+), ([0-9A-F]+)")
TRACED = bool(os.environ.get("TRACE_LIGHT"))
ROUNDS = int(os.environ.get("GROUND_SWITCHES", "40"))


def around(events: list[dict[str, Any]], since: float, until: float) -> list[str]:
    out = []
    for one in events:
        at = one.get("ts", 0) / 1e6
        if not since - 0.005 <= at <= until:
            continue
        args = one.get("args") or {}
        name, step = str(one.get("name")), str(args.get("step", ""))
        found = ID.search(json.dumps(args))
        what = None
        if step == "ParentLocalSurfaceIdAllocator::GenerateId":
            what = "parent"
        elif step == "UpdateFromChild":
            what = "took"
        elif name.startswith("RenderFrameMetadataObserverImpl::OnRender"):
            what = "child drew"
        elif name.startswith("SurfaceQueuedPending"):
            what = "waits " + str(one.get("ph")) + " for " + str(ID.findall(json.dumps(args.get("ActivationDependencies", ""))))
        elif "deadline" in name.lower():
            what = name[:50]
        elif step == "FirstSurfaceEmbedding":
            what = "embedded"
        if what:
            out.append(f"{(at - since) * 1000:.0f} ms {what} {found.groups() if found else ''}")
    return out


def walk(app: Driven, _: Any) -> None:
    site = app.site(switch.page)
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    app.start()
    long = None
    if TRACED:
        import press_trace
        long = press_trace.Long(debug)
        long.begin()
    tabs: dict[str, str] = {}
    for name in switch.COLOURS:
        tabs[name] = app.opened(site.url + name)
        pane = box(app, tabs[name])
        time.sleep(1)
    app.front()
    at = to_screen(app)(*middle(pane))
    ground = "#%02x%02x%02x" % tuple(app.eval(switch.GROUND))
    names = list(switch.COLOURS)
    front = "blue"
    told: list[tuple[str, int, str, float, list[tuple[float, str]]]] = []
    more: list[str] = []
    for case, gap in (("five pages, slowly", 0.7), ("five pages, fast", 0.1), ("twelve more, slowly", 0.7), ("twelve more, fast", 0.1)):
        if case.startswith("twelve") and not more:
            more = [app.opened(f"{site.url}{number}") for number in range(switch.MANY)]
            app.eval(f"orden.workspace.activate({json.dumps(tabs[front])}); return true")
            time.sleep(1.5)
        with switch.Watch(at) as watch:
            waited(lambda: len(watch.seen) > 0, 5)
            went = []
            for number in range(ROUNDS):
                front = names[(names.index(front) + 1) % len(names)]
                began = time.perf_counter()
                app.eval(f"orden.workspace.activate({json.dumps(tabs[front])}); return true")
                went.append((number, front, began))
                time.sleep(max(0.0, began + gap - time.perf_counter()))
        ends = [began for _, _, began in went[1:]] + [went[-1][2] + 1]
        came_all, bare_all = [], 0
        for (number, name, began), end in zip(went, ends):
            shown = switch.runs([one for one in watch.seen if one[0] < end], began)
            came = next((when - began for when, one in shown if one == name), None)
            bare = [round((when - began) * 1000) for when, one in shown if one not in switch.COLOURS]
            if came is not None:
                came_all.append(came * 1000)
            if bare:
                bare_all += 1
                stops = [when for when, _ in shown[1:]] + [end]
                print("BARE", case, number, name, [(one, round((when - began) * 1000), round((stop - when) * 1000)) for (when, one), stop in zip(shown, stops)], flush=True)
            told.append((case, number, name, began, shown))
        if came_all:
            tenth = statistics.quantiles(came_all, n=10) if len(came_all) > 9 else came_all
            print("CHANGES", case, json.dumps({"changes": len(went), "came": len(came_all), "median ms": round(statistics.median(came_all)), "ninth tenth ms": round(tenth[-1]), "most ms": round(max(came_all)), "with the ground": bare_all, "ground": ground}), flush=True)
    if long:
        long.end("all")
        events = sorted((one for one in json.load(open(f"embed-out/long-all-{os.getpid()}.json"))["events"] if one.get("ts")), key=lambda one: one["ts"])
        good = 0
        for case, number, name, began, shown in told:
            bare = any(one not in switch.COLOURS for _, one in shown)
            if not bare:
                good += 1
                if good % 20:
                    continue
            print("WHY" if bare else "WELL", case, number, name, [(one, round((when - began) * 1000)) for when, one in shown][:5], around(events, began, began + 0.3)[:24], flush=True)


if __name__ == "__main__":
    sys.exit(run(walk))
