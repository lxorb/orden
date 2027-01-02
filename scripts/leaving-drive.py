from __future__ import annotations
import json
import time
from typing import Any
from native_app import Driven, run

PAGE = """<!doctype html><title>NAME</title><body style='margin:0;height:100vh;background:GROUND'><script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: 'NAME ' + kind, at: Date.now() }) }).catch(() => {})
document.addEventListener('visibilitychange', () => say('is ' + document.visibilityState))
addEventListener('resize', () => say('resized ' + innerWidth + ' x ' + innerHeight))
say('ready')
</script>"""
WATCH = """
window.looks = []
const ids = %s
const last = {}
const look = (why) => {
  for (const [name, id] of Object.entries(ids)) {
    const one = orden.pages.of(id).stance
    const at = document.querySelector(`embed[data-content-id='${one.surface}']`)
    const css = at ? getComputedStyle(at) : null
    const now = at ? `${css.visibility} ${css.transform} onScreen ${one.onScreen} posing ${one.posing}` : 'no element'
    if (last[name] !== now) window.looks.push([Date.now(), why, name, now])
    last[name] = now
  }
}
const inner = window.__TAURI_INTERNALS__
if (!window.wrapped) {
  window.wrapped = true
  const invoke = inner.invoke
  inner.invoke = (command, args, ...rest) => {
    const began = Date.now()
    const went = invoke(command, args, ...rest)
    if (/^web_/.test(command)) went.then((got) => window.looks.push([Date.now(), 'answer', command, `${Date.now() - began} ms ${JSON.stringify(args).slice(0, 80)} ${String(got).slice(0, 20)}`]), (why) => window.looks.push([Date.now(), 'refused', command, String(why).slice(0, 80)]))
    return went
  }
  const turn = () => { look('frame'); requestAnimationFrame(turn) }
  requestAnimationFrame(turn)
}
return true
"""


def walk(app: Driven, _: Any) -> None:
    def page(asked: Any) -> Any:
        name = asked.path.strip("/") or "a"
        return 200, {}, PAGE.replace("NAME", name).replace("GROUND", {"a": "#00c800", "b": "#0000c8"}.get(name, "#888")).encode()
    site = app.site(page)
    app.start()
    tabs = {}
    for name in "ab":
        since = len(site.said)
        tabs[name] = app.opened(site.url + name)
        site.heard(f"{name} ready", since, 40)
        time.sleep(1.5)
    app.eval(WATCH % json.dumps(tabs))
    def told(what: str, code: str) -> None:
        since = len(site.said)
        began = app.eval(f"window.looks.length = 0; const at = Date.now(); {code}; return at")
        time.sleep(4)
        looks = app.eval("return window.looks")
        names = {tab: name for name, tab in tabs.items()}
        every = [(at - began, "interface", why, what_, now) for at, why, what_, now in looks] + [(one["at"] - began, "page", one["kind"]) for one in site.said[since:]]
        print("DID", what, flush=True)
        for one in sorted(every, key=lambda it: it[0]):
            line = " ".join(str(part) for part in one)
            for tab, name in names.items():
                line = line.replace(tab, name)
            print("   ", line, flush=True)
    for turn in range(3):
        back = "ab"[turn % 2]
        app.eval(f"orden.workspace.activate({json.dumps(tabs[back])}); return true")
        time.sleep(3)
        told(f"open c over {back}", f"window.opened = orden.workspace.openPage({json.dumps(site.url + 'c')}, 'tab')")
        new = app.eval("return orden.workspace.activeTabId")
        tabs["c"] = new
        told(f"go back to {back}", f"orden.workspace.activate({json.dumps(tabs[back])})")
        told("go to c", f"orden.workspace.activate({json.dumps(new)})")
        told(f"close c, {back} comes", f"orden.workspace.close({json.dumps(new)}); orden.workspace.activate({json.dumps(tabs[back])})")
    for turn in range(4):
        to = "ab"[turn % 2]
        since = len(site.said)
        began = app.eval(f"window.looks.length = 0; const at = Date.now(); orden.workspace.activate({json.dumps(tabs[to])}); return at")
        time.sleep(4)
        looks = app.eval("return window.looks")
        all_ = [(at - began, "interface", why, what, now) for at, why, what, now in looks] + [(one["at"] - began, "page", one["kind"]) for one in site.said[since:]]
        print("TO", to, flush=True)
        for one in sorted(all_, key=lambda it: it[0]):
            print("   ", *one, flush=True)


if __name__ == "__main__":
    run(walk)
