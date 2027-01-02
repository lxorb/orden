from __future__ import annotations
import json
import threading
from typing import Any, Callable
from devtools import Session, targets
from native_app import Driven, Hand, agent_press, box, free_port, middle, paced, run, to_screen, waited

MINE, THEIRS = "w", "q"
KEYS, EACH = 600, 150
APART = 0.02
PAGE = """<!doctype html><title>%(name)s</title><style>html,body{margin:0;height:100%%}</style>
<textarea %(how)s style='position:fixed;left:10%%;top:10%%;width:80%%;height:30%%'></textarea>%(more)s
<script>
window.heard = { w: 0, q: 0, pressed: 0 }
addEventListener('keydown', (e) => { if (e.key in heard) heard[e.key]++ }, true)
addEventListener('pointerdown', () => heard.pressed++, true)
const takes = async () => { for (;;) { await fetch('/paused'); window.focus(); document.querySelector('textarea').blur(); document.querySelector('textarea').focus() } }
if ('%(name)s' === 'selfish') takes()
fetch('/said', { method: 'POST', body: JSON.stringify({ kind: '%(name)s ready' }) })
</script>"""
FRAME = "<iframe src='http://localhost:%d/inner' style='position:fixed;left:10%%;top:50%%;width:80%%;height:40%%'></iframe>"
def walk(app: Driven, _: Any) -> None:
    debug = free_port()
    app.env["ORDEN_CEF_DEBUG_PORT"] = str(debug)
    def page(asked: Any) -> tuple[int, dict[str, Any], bytes]:
        name = asked.path.strip("/").split("?")[0] or "mine"
        how = "autofocus" if name == "autofocus" else ""
        if name == "paused":
            threading.Event().wait(0.05)
        return 200, {}, (PAGE % {"name": name, "how": how, "more": FRAME % site.server.server_address[1] if name == "framed" else ""}).encode()
    site = app.site(page)
    app.start()
    app.space("One")
    def opened(name: str) -> str:
        since = len(site.said)
        tab = app.opened(site.url + name)
        if not site.heard(f"{name} ready", since, 40):
            raise SystemExit(f"page {name} never said it was ready")
        box(app, tab)
        return tab
    tabs = {name: opened(name) for name in ("selfish", "framed", "lent", "mine")}
    app.eval("window.heard = 0; addEventListener('keydown', (event) => { if (event.key === 'w') heard++ }, true); return true")
    def session(ending: str) -> Session:
        found = waited(lambda: next((one for one in targets(debug) if str(one.get("url")).endswith(ending)), None), 20)
        if found is None:
            raise SystemExit(f"no page {ending} among {[one.get('url') for one in targets(debug)]}")
        return Session(found)
    mine, lent, framed, selfish = (session("/" + name) for name in ("mine", "lent", "framed", "selfish"))
    inner = session("/inner")
    pages = {"mine": mine, "lent": lent, "framed": framed, "inner": inner, "selfish": selfish}
    for name in ("lent", "framed"):
        app.eval(f"orden.pages.of({json.dumps(tabs[name])}).put({{ lent: true }}); return true")
    hand = Hand()
    app.front()
    at = to_screen(app)(*middle(box(app, tabs["mine"])))
    def key(tools: Session) -> None:
        for kind in ("keyDown", "keyUp"):
            tools.call("Input.dispatchKeyEvent", {"type": kind, "key": THEIRS, "text": THEIRS if kind == "keyDown" else ""})
    def element(tools: Session) -> None:
        root = tools.call("DOM.getDocument")["root"]["nodeId"]
        tools.call("DOM.focus", {"nodeId": tools.call("DOM.querySelector", {"nodeId": root, "selector": "textarea"})["nodeId"]})
    def target(tools: Session) -> None:
        tools.call("Target.activateTarget", {"targetId": tools.call("Target.getTargetInfo")["targetInfo"]["targetId"]})
    def loaded(tools: Session) -> None:
        since = len(site.said)
        tools.call("Page.navigate", {"url": site.url + "autofocus"})
        site.heard("autofocus ready", since, 10)
        since = len(site.said)
        tools.call("Page.navigate", {"url": site.url + "lent"})
        site.heard("lent ready", since, 10)
    def ended(tools: Session) -> None:
        tools.call("Inspector.enable")
        tools.ended("Page.crash", "Inspector.targetCrashed")
        since = len(site.said)
        tools.call("Page.reload")
        site.heard("lent ready", since, 10)
    def press(tools: Session) -> None:
        agent_press(tools, 200, 120)
    def framed_field(tools: Session) -> None:
        agent_press(tools, 200, tools.value("innerHeight * 0.6"))
        key(tools)
    ways: dict[str, tuple[Session, Callable[[Session], None]]] = {
        "nothing": (lent, lambda _: None),
        "press": (lent, press),
        "key": (lent, key),
        "words": (lent, lambda tools: tools.call("Input.insertText", {"text": THEIRS}) and None),
        "DOM.focus": (lent, element),
        "focus() by script": (lent, lambda tools: tools.value("window.focus(); document.querySelector('textarea').focus()") and None),
        "activateTarget": (lent, target),
        "bringToFront": (lent, lambda tools: tools.call("Page.bringToFront") and None),
        "a field in a frame": (framed, framed_field),
        "a page that loads with autofocus": (lent, loaded),
        "a page whose renderer ended and came back": (lent, ended),
    }
    def counted() -> dict[str, dict[str, int]]:
        return {name: tools.value("heard") for name, tools in pages.items()}
    def typing(when: str, tools: Session, act: Callable[[Session], None], many: int, into: str = "mine") -> None:
        before, asked = counted(), app.eval("return heard")
        over = threading.Event()
        acts = [0]
        def agent() -> None:
            while not over.is_set():
                act(tools)
                acts[0] += 1
                over.wait(0.1)
        works = threading.Thread(target=agent, daemon=True)
        works.start()
        for _ in paced(many, APART):
            hand.tap(MINE)
        over.set()
        works.join(20)
        waited(lambda: (mine.value("heard.w") - before["mine"]["w"] if into == "mine" else app.eval("return heard") - asked) == many or None, 3)
        after = counted()
        new = {name: {what: said - (before[name][what] if said >= before[name][what] else 0) for what, said in heard.items()} for name, heard in after.items()}
        own = app.eval("return heard") - asked
        got = new["mine"]["w"] if into == "mine" else own
        astray = {name: heard["w"] for name, heard in new.items() if name != into and heard["w"]}
        print("TYPED", when, "into", into, many, "arrived", got, "astray", astray, "the agent acted", acts[0], "and was heard", {name: (heard["pressed"], heard["q"]) for name, heard in new.items() if name in ("lent", "framed", "inner")}, flush=True)
        if got != many or astray:
            app.wrong.append(f"{when}: {got} of {many} keys of the person arrived in {into}, astray are {astray}")
        if when == "press" and not new["lent"]["pressed"]:
            app.wrong.append(f"{when}: the lent page heard no press of the agent")
        if when == "key" and not new["lent"]["q"]:
            app.wrong.append(f"{when}: the lent page heard no key of the agent")
        if when == "a field in a frame" and (new["framed"]["q"] or not new["inner"]["q"]):
            app.wrong.append(f"{when}: the agent's keys went to {new}, not into the frame it had pressed")
    def everything(tools: Session) -> None:
        for act in (press, element, key):
            act(tools)
    def taken() -> None:
        was = mine.value("heard.pressed")
        hand.click(*at)
        if waited(lambda: mine.value("heard.pressed") > was and mine.value("document.hasFocus()") or None, 5) is not True:
            app.wrong.append(f"the person's own page heard no press; {hand.under()}")
    for when, (tools, act) in ways.items():
        taken()
        typing(when, tools, act, EACH)
    taken()
    typing("press, focus and key", lent, everything, KEYS)
    field = app.until("[...document.querySelectorAll('.webbar input')].find((one) => one.checkVisibility({ visibilityProperty: true }))?.focus(); return document.activeElement?.matches('.webbar input') || null", 10)
    if field is not True:
        raise SystemExit(f"the address field never had the keyboard: {app.eval('return document.activeElement?.outerHTML.slice(0, 200)')}")
    typing("press, focus and key", lent, everything, KEYS, "the address field")
if __name__ == "__main__":
    run(walk)
