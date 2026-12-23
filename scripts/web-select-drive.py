from __future__ import annotations
import json
from typing import Any
from native_app import Driven, Hand, box, run, to_screen, waited

PAGE = (
    "<!doctype html><title>choices</title><style>body{margin:0;font:16px sans-serif}"
    "#pick{position:fixed;left:40px;top:40px;width:240px;height:32px;font-size:16px}"
    "#trap{position:fixed;left:0;top:90px;width:100%;height:600px;border:0;background:#eef}</style>"
    "<select id=pick>" + "".join(f"<option>Choice {n}" for n in range(1, 41)) + "</select><button id=trap>under the list</button>"
    "<script>const said = (body) => fetch('/said', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});"
    "const pick = document.getElementById('pick');"
    "pick.addEventListener('change', () => { said({ kind: 'change', index: pick.selectedIndex }); requestAnimationFrame(() => { pick.selectedIndex = 0 }) });"
    "document.getElementById('trap').addEventListener('pointerdown', () => said({ kind: 'trap' }));"
    "addEventListener('blur', () => said({ kind: 'blur' }));"
    "const size = () => said({ kind: 'size', at: performance.now(), width: innerWidth }); addEventListener('resize', size); size();"
    "let was = false; const look = () => { let now = false; try { now = pick.matches(':open') } catch {}"
    " if (now !== was) { was = now; said({ kind: now ? 'open' : 'shut' }) } requestAnimationFrame(look) }; requestAnimationFrame(look);"
    "const b = pick.getBoundingClientRect(); said({ kind: 'ready', waited: document.visibilityState, box: { x: b.x, y: b.y, width: b.width, height: b.height } })</script>"
).encode()
WATCH = (
    "if (!window.__ownLists) { const seen = (window.__ownLists = []);"
    " new MutationObserver((all) => { for (const one of all) for (const node of one.addedNodes)"
    " if (node instanceof Element && (node.matches('[role=listbox]') || node.querySelector('[role=listbox]'))) seen.push(node.className || node.tagName) })"
    ".observe(document.body, { childList: true, subtree: true }) } return true"
)
SPLIT = (
    "const ws = orden.workspace; const web = %s; const left = ws.panes.focusedId;"
    " ws.openBlank('Note', '# Note' + String.fromCharCode(10, 10) + 'Words beside the page');"
    " const right = ws.panes.split('row', left); if (!right) return null; ws.moveTab(web, right.id); ws.activate(web); return right.id"
)
def walk(app: Driven, _: object) -> None:
    app.start()
    app.eval(WATCH)
    site, hand = app.site(PAGE), Hand()
    def heard(kind: str, since: int, seconds: float) -> dict[str, Any] | None:
        return waited(lambda: next((one for one in site.said[since:] if one["kind"] == kind), None), seconds, 0.05)
    web = app.opened(site.url)
    whole = box(app, web)
    ready = heard("ready", 0, 30)
    if not ready:
        raise SystemExit("the page never said where its select is")
    if ready["waited"] != "visible":
        app.wrong.append(f"alone: the page was {ready['waited']} while it waited out of the way for its first paint, so it was put in the pane unpainted and drops the first press")
    pick = ready["box"]
    def chosen(scene: str) -> None:
        app.front()
        def filled() -> dict[str, float] | None:
            pane = box(app, web)
            width = max((one for one in site.said[:] if one["kind"] == "size"), key=lambda one: one["at"])["width"]
            return pane if abs(pane["width"] - width) <= 1 else None
        pane = waited(filled, 20, 0.05)
        if not pane:
            app.wrong.append(f"{scene}: the page never filled its pane {box(app, web)}")
            return
        at = to_screen(app)
        def pressed(x: float, y: float) -> None:
            hand.click(*at(pane["x"] + pick["x"] + x, pane["y"] + pick["y"] + y))
        since = len(site.said)
        pressed(pick["width"] / 2, pick["height"] / 2)
        opened = heard("open", since, 4)
        pressed(60, pick["height"] + 70)
        change = heard("change", since, 4)
        shut = heard("shut", since, 2) if opened else None
        trapped = any(one["kind"] == "trap" for one in site.said[since:])
        print(f"{scene}: the select at {pick} in the pane at {pane}; the page {'saw the select :open' if opened else 'never saw the select :open (a Mac menu tracks outside the page)'}, "
              f"a press 70 px under the select {'picked choice ' + str(change['index'] + 1) if change else 'picked nothing'}"
              f"{', and reached the page under the list' if trapped else ''}{', and the list shut' if shut else ''}", flush=True)
        if trapped or not change or change["index"] < 1:
            app.wrong.append(f"{scene}: a press in the engine's list under the select picked no choice: {'it reached the page under it' if trapped else change}")
        if opened and not shut:
            app.wrong.append(f"{scene}: the engine's list stayed open after a choice was picked")
    chosen("alone")
    since = len(site.said)
    listed = [app.eval("return (await window.__TAURI_INTERNALS__.invoke('extensions_list')).length", 60) for _turn in range(3)]
    lost = heard("blur", since, 1)
    print(f"alone: the page {'lost' if lost else 'kept'} the keyboard while Orden asked its hidden page for the extensions, which are {listed}", flush=True)
    if lost or not all(isinstance(one, int) for one in listed):
        app.wrong.append(f"alone: a hidden page of Orden's own took the keyboard from the page, or never answered: {lost} {listed}")
    if not isinstance(app.eval(SPLIT % json.dumps(web)), str):
        raise SystemExit("no note beside the page")
    if not waited(lambda: box(app, web)["x"] > whole["x"] + 1, 20):
        raise SystemExit("the page beside the note was never shown")
    chosen("beside a note")
    own = app.eval("return window.__ownLists")
    print(f"lists Orden drew of its own: {own}", flush=True)
    if own != []:
        app.wrong.append(f"Orden drew a list of its own for the page's select: {own}")
if __name__ == "__main__":
    run(walk)
