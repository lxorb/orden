from __future__ import annotations
import collections
import json
import os
import re
import threading
import time
import urllib.request
from typing import Any
from devtools import Session

CATEGORIES = ["viz", "input", "benchmark", "graphics.pipeline", "disabled-by-default-viz.hit_testing_flow", "disabled-by-default-viz.surface_id_flow", *os.environ.get("TRACE_MORE", "").split()]
LIGHT = bool(os.environ.get("TRACE_LIGHT"))
if LIGHT:
    CATEGORIES = ["disabled-by-default-viz.surface_id_flow", "viz"]
KEEP = ("AllocatorUpdate", "IdAllocator", "OnLocalSurfaceIdChanged", "OnRenderFrameSubmission", "FrameSinkHierarchy", "InvalidateFrameSinkId", "CreateCompositorFrameSink", "LocalSurfaceId.Embed.Flow", "Event.Pipeline", "UnregisterCompositorFrameSinkSupport", "process_name", "SurfaceQueuedPending", "deadline passed", "ActivateFrame", "Display::DrawAndSwap", "GarbageCollect")


def kept(one: dict[str, Any]) -> bool:
    return any(word in str(one.get("name")) for word in KEEP)


class Long:
    def __init__(self, debug: int) -> None:
        with urllib.request.urlopen(f"http://127.0.0.1:{debug}/json/version", timeout=10) as answer:
            self.tools = Session(json.loads(answer.read()))
        self.marks: list[tuple[float, str]] = []
        self.on = False

    def begin(self) -> None:
        if self.on:
            return
        self.tools.call("Tracing.start", {"traceConfig": {"recordMode": "recordContinuously", "traceBufferSizeInKb": 400000, "includedCategories": CATEGORIES, "excludedCategories": ["*"]}})
        self.on = True

    def mark(self, what: str) -> None:
        self.marks.append((time.perf_counter(), what))

    def end(self, name: str) -> None:
        if not self.on or (LIGHT and name not in ("dead", "all")):
            return
        self.on = False
        self.mark("end")
        self.tools.events.clear()
        self.tools.call("Tracing.end")
        for _ in range(120):
            self.tools.listen(0.5)
            if any(one["method"] == "Tracing.tracingComplete" for one in self.tools.events):
                break
        every = [one for event in self.tools.events if event["method"] == "Tracing.dataCollected" for one in event["params"]["value"]]
        last = max((one.get("ts", 0) for one in every if "FirstSurfaceEmbedding" in str(one.get("args"))), default=0)
        ranges = []
        for one in every:
            if str(one.get("name")).startswith("cc::"):
                found = sorted(set(re.findall(r"SurfaceRange\([^\"]*", json.dumps(one.get("args")))))
                ranges.append({"ts": one.get("ts"), "pid": one.get("pid"), "name": one.get("name"), "id": one.get("id"), "ranges": found})
                one["args"] = {}
        near = [one for one in every if last - 300000 <= one.get("ts", 0) <= last + 300000 and not str(one.get("name")).startswith(("SoftwareRenderer", "auto "))]
        press = max((one.get("ts", 0) for one in every), default=0)
        near += [one for one in every if one.get("ts", 0) >= press - 1500000 and "input" in str(one.get("cat"))]
        few = [one for one in every if kept(one)]
        print("TRACED", name, "events", len(every), "kept", len(few), collections.Counter(one.get("name") for one in few).most_common(20), flush=True)
        with open(f"embed-out/long-{name}-{os.getpid()}.json", "w") as out:
            json.dump({"marks": self.marks, "events": few, "near": near, "ranges": [one for one in ranges if one["ranges"]]}, out)
