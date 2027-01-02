from __future__ import annotations
import collections
import importlib
import json
import time
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen, waited

asks = importlib.import_module("page-asks-drive")
EARS = """
window.ears = []
for (const kind of ['pointerdown', 'pointermove', 'mouseup', 'focusin', 'focusout'])
  addEventListener(kind, (event) => {
    const last = ears.at(-1)
    const what = `${kind} ${event.target?.tagName ?? 'window'}.${String(event.target?.className ?? '').slice(0, 30)}`
    if (last?.[1] !== what) ears.push([Date.now(), what])
  }, true)
return true
"""
STATE = """
const [x, y] = [%s, %s]
const over = document.elementsFromPoint(x, y).slice(0, 4).map((one) => one.tagName + '.' + String(one.className).slice(0, 30))
const embeds = [...document.querySelectorAll('embed')].map((one) => [one.dataset.contentId.slice(0, 4), one.style.visibility, one.parentElement.className.slice(0, 5) || 'shelf'])
return { over, embeds, focus: document.activeElement?.tagName, hover: [...document.querySelectorAll(':hover')].at(-1)?.tagName }
"""
NAMES = ("windows", "fonts", "idle", "downloads", "usb", "serial", "hid", "camera", "file", "save", "colour", "date", "notify")


def walk(app: Driven, _: Any) -> None:
    def page(asked: Any) -> tuple[int, dict[str, str], bytes]:
        name = asked.path[1:]
        if name.startswith("file") and name != "file":
            return 200, {"content-type": "application/octet-stream"}, b"a file"
        body = asks.PAGE % asks.ASKS.get(name, "")
        return 200, {"cache-control": "no-store"}, body.replace("say('ready')", "addEventListener('resize', () => say('resized ' + innerWidth + ' x ' + innerHeight)); document.addEventListener('visibilitychange', () => say('is ' + document.visibilityState)); addEventListener('pointermove', () => say('moved'), { once: true }); say('ready')").replace("{ kind, ...more }", "{ kind, at: Date.now(), ...more }").encode()
    site = app.site(page)
    site.url = site.url.replace("127.0.0.1", "localhost")
    app.start()
    app.eval(EARS)
    hand = Hand()
    counts: collections.Counter[str] = collections.Counter()
    for round_ in range(4):
        for name in NAMES:
            since = len(site.said)
            app.front()
            app.eval("ears.length = 0; return true")
            tab = app.opened(site.url + name)
            if not site.heard("ready", since, 30):
                counts["never ready"] += 1
                continue
            place = middle(box(app, tab))
            spot = to_screen(app)(*place)
            began = time.time() * 1000
            hand.click(*spot)
            first = bool(site.heard("pressed", since, 2))
            case = "at once"
            if not first:
                print("UNHEARD", round_, name, hand.under(), app.eval(STATE % place), flush=True)
                print("   interface", [(round(at - began), what) for at, what in app.eval("return ears")], flush=True)
                case = "never"
                for more in range(4):
                    time.sleep(1)
                    hand.click(*spot)
                    if site.heard("pressed", since, 1):
                        case = f"at press {more + 2}"
                        break
                if case == "never":
                    app.eval("orden.workspace.activate(orden.workspace.tabs[0].id); return true")
                    time.sleep(1)
                    app.eval(f"orden.workspace.activate({json.dumps(tab)}); return true")
                    time.sleep(1)
                    hand.click(*spot)
                    case = f"never, after a change of tab {bool(site.heard('pressed', since, 1))}"
                print("   then", case, [(round(one["at"] - began), one["kind"]) for one in site.said[since:]], flush=True)
            counts[f"heard {case}"] += 1
            hand.tap("q")
            site.heard("key q", since, 2)
            waited(lambda: app.eval(asks.ASKED) or None, 3)
            went = len(site.said)
            for _ in range(3):
                hand.tap("Escape")
                hand.click(*spot)
                hand.tap("x")
                if site.heard("key x", went, 1):
                    break

            def answered() -> bool | None:
                if refuse := app.eval(asks.REFUSE):
                    hand.click(*to_screen(app)(*middle(refuse)))
                return not app.eval(asks.ASKED) or None
            waited(answered, 10)
            app.eval(f"void orden.workspace.close({json.dumps(tab)}); return true", 10)
            app.until(f"return !orden.workspace.tabs.some((one) => one.id === {json.dumps(tab)}) || null", 10)
    for case, count in sorted(counts.items()):
        print("COUNT", count, case, flush=True)


if __name__ == "__main__":
    run(walk)
