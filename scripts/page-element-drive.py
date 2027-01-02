from __future__ import annotations
import json
import sys
from typing import Any
from devtools import Session, crash, targets
from native_app import Driven, Hand, box, free_port, middle, on_screen, run, to_screen, waited

PAGE = """<!doctype html><title>%(name)s</title><style>html,body{margin:0}body{height:4000px;background:%(ground)s}</style>
<textarea style='position:fixed;inset:10%%;width:80%%;height:80%%'></textarea>
<script>
const say = (kind, more) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind: '%(name)s ' + kind, ...more }) })
addEventListener('keydown', (e) => say('key', { key: e.key }), true)
addEventListener('pointerdown', () => say('pressed'), true)
addEventListener('resize', () => say('resized', { width: innerWidth, height: innerHeight }))
addEventListener('dblclick', () => document.documentElement.requestFullscreen(), true)
document.addEventListener('fullscreenchange', () => say(document.fullscreenElement ? 'fills' : 'shrinks', { width: innerWidth, height: innerHeight }))
say('ready')
</script>"""
GROUNDS = {"a": "#00c800", "b": "#0000c8", "c": "#c86400"}
MANY = 20
SAYS = "document.querySelector('.hole.filling .way')?.textContent"
PLACES = (
    "return orden.pages.each().map(([id, one]) => { const up = document.querySelectorAll(`embed[data-content-id='${one.stance.surface}']`);"
    " return { id, live: one.live, shown: one.shown, embeds: up.length, width: up[0]?.offsetWidth ?? 0, height: up[0]?.offsetHeight ?? 0 } })"
)
STRAY = (
    "const known = orden.pages.each().map(([, one]) => one.stance.surface);"
    " return [...document.querySelectorAll('embed')].filter((one) => !known.includes(one.dataset.contentId)).length"
)
def walk(app: Driven, _: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    def page(asked: Any) -> tuple[int, dict[str, Any], bytes]:
        name = asked.path.strip("/").split("?")[0] or "a"
        return 200, {}, (PAGE % {"name": name, "ground": GROUNDS.get(name, "#888")}).encode()
    site = app.site(page)
    app.start()
    hand = Hand()
    def arrived(name: str) -> str:
        since = len(site.said)
        tab = app.opened(site.url + name)
        if not site.heard(f"{name} ready", since, 40):
            raise SystemExit(f"page {name} never said it was ready; {app.eval(PLACES)}")
        return tab
    def reading(name: str, what: str) -> Any:
        found = next((one for one in targets(debug) if one.get("type") == "page" and str(one.get("url")).startswith(site.url + name)), None)
        if found is None:
            raise SystemExit(f"no page {name} among {[one.get('url') for one in targets(debug)]}")
        tools = Session(found)
        try:
            return tools.value(what)
        finally:
            tools.close()
    def settled(name: str) -> None:
        since = len(site.said)
        reading(name, "void requestAnimationFrame(() => requestAnimationFrame(() => say('drawn')))")
        if not site.heard(f"{name} drawn", since, 20):
            app.wrong.append(f"page {name} is on the screen and draws nothing")
    def kinds(since: int, ending: str) -> list[str]:
        return [str(one["kind"]) for one in site.said[since:] if str(one["kind"]).endswith(ending)]
    def typed(key: str, into: str | None, when: str) -> None:
        since = len(site.said)
        hand.tap(key)
        heard = waited(lambda: kinds(since, " key") or None, 4 if into else 1) or []
        if heard != ([f"{into} key"] if into else []):
            app.wrong.append(f"{when}: {key} was heard by {heard or 'no page'}, not by {into or 'none'}; the interface's focus is on {app.eval('return document.activeElement?.tagName')}")
    def pressed(tab: str, name: str, when: str) -> None:
        since = len(site.said)
        hand.click(*to_screen(app)(*middle(box(app, tab))))
        if not site.heard(f"{name} pressed", since):
            app.wrong.append(f"{when}: a press on page {name} was not heard by it; heard {kinds(since, '')}; {hand.under()}")
    def unloaded(since: int, when: str) -> None:
        if again := kinds(since, " ready"):
            app.wrong.append(f"{when}: {again} loaded anew")
    def one_window(when: str) -> None:
        if waited(lambda: len(on_screen(app.pid)) == 1 or None, 5) is not True:
            app.wrong.append(f"{when}: the app has the windows {on_screen(app.pid)} on the screen, not its own alone")
    def places(when: str, shown: set[str]) -> None:
        said = waited(lambda: (lambda all_: all_ if {one["id"] for one in all_ if one["shown"]} == shown else None)(app.eval(PLACES)), 10) or app.eval(PLACES)
        for one in said:
            if one["live"] and (one["embeds"] != 1 or one["width"] < 1 or one["height"] < 1):
                app.wrong.append(f"{when}: a live page has not exactly one element with a size: {one}")
            if not one["live"] and one["embeds"]:
                app.wrong.append(f"{when}: a page that is not live has an element: {one}")
        if {one["id"] for one in said if one["shown"]} != shown:
            app.wrong.append(f"{when}: shown are {said}, not {shown}")
        if stray := app.eval(STRAY):
            app.wrong.append(f"{when}: {stray} elements belong to no page")

    a = arrived("a")
    app.front()
    pressed(a, "a", "the first page")
    typed("a", "a", "after a press in the first page")
    reading("a", "scrollTo(0, 700)")
    was = reading("a", "[innerWidth, innerHeight, scrollY]")
    b = arrived("b")
    places("a second tab opened", {b})
    since = len(site.said)
    for _ in range(3):
        for tab in (a, b):
            app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
            box(app, tab)
            settled("a" if tab == a else "b")
    app.eval(f"orden.workspace.activate({json.dumps(a)}); return true")
    box(app, a)
    settled("a")
    now = reading("a", "[innerWidth, innerHeight, scrollY]")
    if now != was:
        app.wrong.append(f"a hidden and shown again: it was {was} and is {now}")
    if resized := kinds(since, " resized"):
        app.wrong.append(f"tabs changed and the pages heard {resized}")
    unloaded(since, "tabs changed")
    typed("s", "a", "the tab of a page that had the keyboard came back")

    app.eval(f"const ws = orden.workspace; ws.dropTab({json.dumps(b)}, {{ kind: 'pane', paneId: ws.tabById({json.dumps(a)}).paneId, zone: 'right' }}); return true")
    box(app, a), box(app, b)
    settled("a"), settled("b")
    places("two panes", {a, b})
    unloaded(since, "a tab moved to a new pane")
    pressed(a, "a", "two panes")
    typed("d", "a", "one press in the left page")
    pressed(b, "b", "two panes")
    typed("f", "b", "one press in the right page")

    since = len(site.said)
    app.reload()
    a, b = (app.until(f"return orden.pages.each().find(([, one]) => one.url?.endsWith('/{name}'))?.[0] ?? null", 20) for name in "ab")
    app.front()
    box(app, a), box(app, b)
    places("the interface loaded anew", {a, b})
    pressed(a, "a", "the interface loaded anew")
    typed("g", "a", "the interface loaded anew")

    since = len(site.said)
    at = to_screen(app)(*middle(box(app, a)))
    hand.twice(*at)
    if not site.heard("a fills", since, 10):
        app.wrong.append("a page that asked for the whole screen never had it")
    else:
        fills = "const at = document.querySelector('.hole.filling > embed')?.getBoundingClientRect(); return at && at.x === 0 && at.y === 0 && at.width === innerWidth && at.height === innerHeight || null"
        if app.until(fills, 10) is not True:
            app.wrong.append("a page that fills the screen does not fill the interface")
        if app.until(f"return {SAYS}?.includes('127.0.0.1 is full screen. Hold Esc to leave.') || null", 5) is not True:
            app.wrong.append(f"nothing says which page fills the screen and how to leave it: {app.eval(f'return {SAYS}')}")
        typed("h", "a", "in full screen")
        one_window("in full screen")
        hand.tap("Escape")
        if not site.heard("a shrinks", since, 10):
            app.wrong.append("Escape did not end a page's full screen")
        box(app, a)
        if app.until("return document.fullscreenElement === null && !document.querySelector('.hole.filling') || null", 10) is not True:
            app.wrong.append("a page gave the whole screen back and the interface still fills it")
        settled("a")
        typed("j", "a", "after full screen")
        one_window("after full screen")

        since = len(site.said)
        hand.twice(*at)
        if not site.heard("a fills", since, 10):
            app.wrong.append("a page never had the whole screen a second time")
        over = app.opened(site.url + "c")
        if not site.heard("a shrinks", since, 10):
            app.wrong.append("another tab came to the front and the page still has the whole screen")
        app.eval(f"orden.workspace.close({json.dumps(over)}); orden.workspace.activate({json.dumps(a)}); return true")
        if app.until("return document.fullscreenElement === null && !document.querySelector('.hole.filling') || null", 10) is not True:
            app.wrong.append("another tab came to the front and the interface still fills the screen")
        box(app, a)
        typed("i", "a", "left in full screen and come back to")
        one_window("left in full screen and come back to")

        since = len(site.said)
        reading("a", "void navigator.keyboard.lock(['Escape']).then(() => say('keeps Escape'), (why) => say('has no lock', { why: String(why) }))")
        hand.twice(*at)
        if not site.heard("a fills", since, 10):
            app.wrong.append("a page that locks the keyboard never had the whole screen")
        if app.until(f"return {SAYS} || null", 5) is None:
            app.wrong.append("nothing says that a page with the keyboard locked fills the screen")
        hand.key("Escape", True)
        left = site.heard("a shrinks", since, 4)
        hand.key("Escape", False)
        print("KEYBOARD LOCK", site.said[since:], flush=True)
        if not left:
            app.wrong.append("Escape held for four seconds did not end the full screen of a page that keeps Escape")
        if app.until("return document.fullscreenElement === null && !document.querySelector('.hole.filling') || null", 10) is not True:
            app.wrong.append("Escape was held and the interface still fills the screen")
    unloaded(since, "full screen")

    if sys.platform != "linux":
        app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|minimize', { label: 'main' }); return true", 20)
        away = "return (await window.__TAURI_INTERNALS__.invoke('plugin:window|is_minimized', { label: 'main' })) === %s || null"
        if app.until(away % "true", 15) is not True:
            app.wrong.append("the window did not go away")
        app.front()
        if app.until(away % "false", 15) is not True:
            app.wrong.append("the window did not come back")
        settled("a")
        typed("k", "a", "the window was away and came back")

    crash(debug, site.url + "b")
    if app.until(f"return orden.pages.of({json.dumps(b)}).life.at === 'over' || null", 15) is not True:
        app.wrong.append("the renderer of the other page ended and its tab never said so")
    places("a page's renderer ended", {a})
    typed("l", "a", "the other page's renderer ended")

    app.eval(f"orden.workspace.close({json.dumps(b)}); return true")
    before = sum(one.get("type") == "page" for one in targets(debug))
    since = len(site.said)
    tabs = [app.opened(f"{site.url}c?{n}") for n in range(MANY)]
    waited(lambda: len(kinds(since, "c ready")) >= MANY or None, 90)
    places(f"{MANY} tabs opened", {tabs[-1]})
    app.eval(f"for (const tab of {json.dumps(tabs)}) orden.workspace.close(tab); return true", 30)
    left = waited(lambda: sum(one.get("type") == "page" for one in targets(debug)) <= before or None, 30)
    if left is not True:
        app.wrong.append(f"{MANY} tabs closed and {sum(one.get('type') == 'page' for one in targets(debug)) - before} of their pages are still there")
    app.eval(f"orden.workspace.activate({json.dumps(a)}); return true")
    places(f"{MANY} tabs closed", {a})
    pressed(a, "a", f"{MANY} tabs closed")
    typed("z", "a", f"{MANY} tabs closed")
if __name__ == "__main__":
    run(walk)
