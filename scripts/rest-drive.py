from __future__ import annotations
import json
import urllib.request
from typing import Any
from devtools import Session
from native_app import Driven, free_port, paced, run, waited

SECONDS = 10
MOST = 10
CARETS = {"a note": ".cm-content", "a table's cell": ".orden-table td"}
NOTE = "orden.workspace.openBlank('Rest', ['Words at rest', '', '| one | two |', '| --- | --- |', '| three | four |', ''].join(String.fromCharCode(10))); return true"
SCENES = {
    **dict.fromkeys(CARETS, NOTE),
    "a new tab": "orden.workspace.newTab(); return true",
    "Settings": "orden.workspace.openSettings(); return true",
    "the graph": "orden.workspace.openGraph(); return true",
    "a new chat": "orden.workspace.openChat(); return true",
}
FOCUS = (
    "const one = [...document.querySelectorAll('%s')].find((it) => it.checkVisibility());"
    " one?.focus(); return (!!one && document.activeElement === one) || null"
)
RUNNING = (
    "return document.getAnimations().filter((one) => one.playState === 'running')"
    ".map((one) => `${one.animationName ?? one.id} on ${one.effect?.target?.className}`)"
)
def rested() -> None:
    for _ in paced(SECONDS, 1):
        pass
def frames(browser: Session) -> dict[str, float]:
    browser.events.clear()
    traced = {"includedCategories": ["devtools.timeline", "disabled-by-default-devtools.timeline.frame"], "excludedCategories": ["*"]}
    started = browser.call("Tracing.start", {"transferMode": "ReportEvents", "traceConfig": traced})
    if "error" in started:
        raise SystemExit(f"no trace: {started}")
    rested()
    browser.call("Tracing.end")
    if waited(lambda: browser.listen(1) or any(one["method"] == "Tracing.tracingComplete" for one in browser.events) or None) is None:
        raise SystemExit("the trace never came")
    found = [event["name"] for one in browser.events if one["method"] == "Tracing.dataCollected" for event in one["params"]["value"]]
    return {name: found.count(name) / SECONDS for name in ("BeginFrame", "DrawFrame")}
def walk(app: Driven, _: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    app.start()
    with urllib.request.urlopen(f"http://127.0.0.1:{debug}/json/version", timeout=10) as answer:
        browser = Session({"webSocketDebuggerUrl": json.loads(answer.read())["webSocketDebuggerUrl"]})
    app.ends.append(browser.close)
    for what, opened in SCENES.items():
        app.eval(opened)
        caret = CARETS.get(what)
        if caret and app.until(FOCUS % caret, 15) is not True:
            raise SystemExit(f"{what} never took the caret")
        rested()
        seen = frames(browser)
        print(f"{what}, at rest for {SECONDS} s: {seen['BeginFrame']:.1f} frames begun a second, {seen['DrawFrame']:.1f} drawn", flush=True)
        if seen["BeginFrame"] > MOST:
            app.wrong.append(f"{what}, with nobody at it, kept the compositor at {seen['BeginFrame']:.0f} frames a second, more than {MOST}; running: {app.eval(RUNNING)}")
        if caret and seen["DrawFrame"] < 1:
            app.wrong.append(f"the caret in {what} did not blink: {seen['DrawFrame']:.1f} frames drawn a second")
if __name__ == "__main__":
    run(walk)
