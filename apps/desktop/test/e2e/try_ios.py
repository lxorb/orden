import http.server
import json
import os
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from pathlib import Path

DEVICE = os.environ["DEVICE"]
SHOTS = Path("shots")
SHOTS.mkdir(exist_ok=True)
WS = "window.ordenApp.workspace"
ASKED: list = []
SAID: dict = {}
TURN = threading.Condition()
WRONG: list = []


class Bridge(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_a):
        pass

    def send(self, body):
        data = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        with TURN:
            TURN.wait_for(lambda: ASKED, 5)
            one = ASKED.pop(0) if ASKED else {}
        try:
            self.send(one)
        except OSError:
            if one:
                with TURN:
                    ASKED.insert(0, one)
                    TURN.notify_all()

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        with TURN:
            SAID[body["id"]] = body
            TURN.notify_all()
        self.send({})


COUNT = [0]


def ev(js, patience=20):
    with TURN:
        COUNT[0] += 1
        mine = COUNT[0]
        ASKED.append({"id": mine, "js": js})
        TURN.notify_all()
        if not TURN.wait_for(lambda: mine in SAID, patience):
            ASKED[:] = [one for one in ASKED if one["id"] != mine]
            raise RuntimeError(f"the page did not answer: {js[:90]}")
        said = SAID.pop(mine)
    if "error" in said:
        raise RuntimeError(f"{js[:120]}: {said['error']}")
    return said["value"]


def wda(method, path, body=None, patience=60):
    asked = urllib.request.Request(
        f"http://127.0.0.1:8100{path}",
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(asked, timeout=patience) as answer:
        return json.loads(answer.read())["value"]


SESSION = [""]


def s(method, path, body=None):
    return wda(method, f"/session/{SESSION[0]}{path}", body)


def simctl(*args, check=True):
    done = subprocess.run(["xcrun", "simctl", *args], capture_output=True, text=True, timeout=180)
    if check and done.returncode:
        raise RuntimeError(f"simctl {args}: {done.stderr}")
    return done.stdout


def say(*words):
    print(*words, flush=True)


def wrong(words):
    WRONG.append(words)
    say("  WRONG:", words)


def check(good, words):
    if not good:
        wrong(words)
    return good


def shot(name):
    simctl("io", DEVICE, "screenshot", str(SHOTS / f"{name}.png"), check=False)


def until(patience, ready, every=0.3):
    end = time.monotonic() + patience
    while True:
        got = None
        try:
            got = ready()
        except (RuntimeError, OSError):
            pass
        if got:
            return got
        if time.monotonic() > end:
            return got
        time.sleep(every)


def touch(x, y, held=0.05):
    s("POST", "/actions", {"actions": [{"type": "pointer", "id": "f", "parameters": {"pointerType": "touch"}, "actions": [
        {"type": "pointerMove", "duration": 0, "x": int(x), "y": int(y)},
        {"type": "pointerDown", "button": 0},
        {"type": "pause", "duration": int(held * 1000)},
        {"type": "pointerUp", "button": 0}]}]})


def box(selector):
    return ev(f"(() => {{ const at = document.querySelector({json.dumps(selector)}); if (!at) return null; const b = at.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom, visualViewport.offsetTop] }})()")


def press(selector):
    at = until(10, lambda: box(selector))
    if not at:
        raise RuntimeError(f"no {selector} to press")
    touch((at[0] + at[2]) / 2, (at[1] + at[3]) / 2 - at[4])


KEYS: dict = {}


def keyboard():
    found = s("POST", "/elements", {"using": "class chain", "value": "**/XCUIElementTypeKeyboard"})
    if not found:
        return None
    return s("GET", f"/element/{found[0]['ELEMENT']}/rect")


def keys(page="letters", fresh=False):
    way = f"{page}-{s('GET', '/orientation')}"
    if way in KEYS and not fresh:
        return KEYS[way]
    tree = s("GET", "/source?format=json")
    where = {}

    def walk(one, inside):
        inside = inside or one.get("type") == "Keyboard"
        if inside and one.get("type") in ("Key", "Button"):
            r = one["rect"]
            name = one.get("name") or one.get("label") or ""
            where[name if len(name) > 1 else name.lower()] = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
        for child in one.get("children", []):
            walk(child, inside)

    walk(tree, False)
    KEYS[way] = where
    say("   keys", page, sorted(where))
    return where


def finger(*spots, gap=0.06):
    acts = []
    for x, y in spots:
        acts += [
            {"type": "pointerMove", "duration": 0, "x": int(x), "y": int(y)},
            {"type": "pointerDown", "button": 0},
            {"type": "pause", "duration": 45},
            {"type": "pointerUp", "button": 0},
            {"type": "pause", "duration": int(gap * 1000)},
        ]
    s("POST", "/actions", {"actions": [{"type": "pointer", "id": "f", "parameters": {"pointerType": "touch"}, "actions": acts}]})


def key(name, where):
    names = {" ": ("space", "Space"), "\n": ("Return", "return"), "\b": ("delete", "Delete"), "123": ("more", "numbers"), "abc": ("more", "letters")}
    for one in names.get(name, (name,)):
        if one in where:
            return where[one]
    raise RuntimeError(f"no key {name!r} among {sorted(where)}")


def typed(words):
    where = keys()
    finger(*[key(letter, where) for letter in words])
    time.sleep(0.4)


def signs(words):
    finger(key("123", keys()))
    time.sleep(0.6)
    numbers = keys("numbers")
    for letter in words:
        if letter in numbers:
            finger(key(letter, numbers))
        else:
            finger(numbers.get("shift") or numbers["more, symbols"])
            time.sleep(0.5)
            finger(key(letter, keys("symbols")))
            finger(keys("symbols").get("shift") or keys("symbols")["more, numbers"])
            time.sleep(0.5)
    finger(key("abc", numbers))
    time.sleep(0.6)


DOC = "window.orden.state.doc.toString()"
PLACE = """(() => {
  const view = window.orden, style = getComputedStyle(document.documentElement)
  const caret = view.coordsAtPos(view.state.selection.main.head)
  const bar = document.querySelector('.orden-bar.docked')?.getBoundingClientRect()
  return { caret: caret && [Math.round(caret.top), Math.round(caret.bottom), Math.round(caret.left)], bar: bar && [Math.round(bar.top), Math.round(bar.bottom)],
    window: [innerWidth, innerHeight], seen: [Math.round(visualViewport.offsetTop), Math.round(visualViewport.height)], scrolled: [scrollX, scrollY],
    insets: ['top', 'right', 'bottom', 'left'].map((edge) => style.getPropertyValue('--inset-' + edge)), keyboard: style.getPropertyValue('--keyboard'),
    focused: view.hasFocus, line: view.state.selection.main.head, length: view.state.doc.length }
})()"""


def made(title, body):
    head = json.dumps(f"# {title}\n\n{body}")
    ev(f"{WS}.noteFrom({head}, {WS}.activeSpace.root).then((path) => {WS}.openEntry(path)).then(() => true)")
    if not until(15, lambda: ev(f"{WS}.active?.path?.endsWith({json.dumps(f'/{title}.md')}) && !!document.querySelector('.cm-content')")):
        raise RuntimeError(f"{title} did not open")
    ev(f"{WS}.closePanel?.()")
    time.sleep(1)
    return ev(f"{WS}.active.path")


def into():
    at = box(".cm-content")
    touch((at[0] + at[2]) / 2, min(at[3] - 12, at[1] + 420))
    if not until(10, keyboard):
        raise RuntimeError("the keyboard never came up")
    time.sleep(0.8)
    ev("(() => { const view = window.orden; view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true }) })()")
    time.sleep(0.4)


def starts():
    shot("first")
    say("   ", ev("[document.title, innerWidth, innerHeight, devicePixelRatio, navigator.userAgent, navigator.maxTouchPoints]"))
    ev("[...document.querySelectorAll('button')].find((one) => one.innerText.trim() === 'Use without an account').click()")
    if not until(30, lambda: ev(f"!!{WS}.activeSpace")):
        raise RuntimeError("no space")
    time.sleep(2)
    shot("space")


def words():
    made("Capitals", "")
    into()
    shot("keyboard")
    say("   place", ev(PLACE))
    say("   keyboard", keyboard())
    say("   field", ev("['autocapitalize','autocorrect','spellcheck','writingsuggestions'].map((one) => document.querySelector('.cm-content').getAttribute(one))"))
    typed("heron teh reed\nstork ")
    said = ev(DOC)
    say(f"   fingers wrote {said!r}")
    check("Heron the reed\nStork " in said, f"capitals and corrections: {said!r}")
    typed("one  ")
    say(f"   two spaces wrote {ev(DOC)[-12:]!r}")
    shot("words")


def enters():
    made("Rows", "")
    into()
    bad = 0
    for at in range(25):
        before = ev("window.orden.state.doc.lines")
        typed("heron\n")
        after = ev("window.orden.state.doc.lines")
        if after != before + 1:
            bad += 1
            say(f"   row {at}: {before} became {after}: {ev(DOC)[-40:]!r}")
    say(f"   {bad} of 25 Enters wrong", ev(PLACE))
    check(bad == 0, f"{bad} of 25 Enters wrong")
    shot("rows")
    place = ev(PLACE)
    check(place["bar"] is None or place["caret"][1] <= place["bar"][0] + 1, f"the caret stands behind the bar: {place}")
    made("List", "- one")
    into()
    typed("\ntwo\n\nend")
    say(f"   a list: {ev(DOC)!r}")
    made("Tasks", "- [ ] one")
    into()
    typed("\ntwo")
    say(f"   tasks: {ev(DOC)!r}")


def smart():
    made("Signs", "")
    into()
    signs("--- ")
    say(f"   three dashes: {ev(DOC)!r}")
    check("---" in ev(DOC), f"three dashes became {ev(DOC)[-6:]!r}")
    signs("\"")
    typed("reed")
    signs("\"' ")
    say(f"   quotes: {ev(DOC)!r}")
    signs("...")
    say(f"   dots: {ev(DOC)!r}")
    shot("signs")


def links():
    made("Links", "see ")
    into()
    signs("[[")
    shown = until(6, lambda: box(".cm-tooltip-autocomplete"))
    shot("links")
    say(f"   list {shown}, place {ev(PLACE)}, doc {ev(DOC)!r}")
    if not check(shown, "no list after [["):
        return
    place = ev(PLACE)
    check(shown[1] >= float(place["insets"][0].replace("px", "") or 0) and shown[3] <= (place["bar"] or [9999])[0] + 1, f"the list stands from {shown[1]} to {shown[3]}: {place}")
    typed("cap")
    time.sleep(0.5)
    shot("links-cap")
    press(".cm-tooltip-autocomplete li")
    time.sleep(0.6)
    say(f"   linked: {ev(DOC)!r}, keyboard {bool(keyboard())}")
    check("[[Capitals]]" in ev(DOC), f"the suggested note is not linked: {ev(DOC)!r}")


def menus():
    made("Menu", "heron stands in the reeds and waits for a long time")
    time.sleep(1)
    at = ev("(() => { const view = window.orden, box = view.coordsAtPos(view.state.doc.toString().indexOf('stands') + 3); return [box.left, (box.top + box.bottom) / 2] })()")
    touch(at[0], at[1], 1.0)
    time.sleep(1.5)
    shot("held-word")
    say("   ", ev("[!!document.querySelector('.menu'), window.orden.state.sliceDoc(window.orden.state.selection.main.from, window.orden.state.selection.main.to)]"), box(".menu"), ev(PLACE))


def turns():
    path = made("Turned", "\n".join(f"line {at}" for at in range(30)))
    into()
    typed("osprey")
    before = ev(DOC)
    for way in ("LANDSCAPE", "PORTRAIT", "LANDSCAPE", "PORTRAIT"):
        s("POST", "/orientation", {"orientation": way})
        time.sleep(3)
        place = ev(PLACE)
        shot(f"turned-{way.lower()}")
        say(f"   {way}: {place}, keyboard {keyboard()}")
        check(ev(DOC) == before, f"{way} changed the words")
        check(place["focused"], f"{way}: the note lost the caret")
        if place["bar"] and place["caret"]:
            check(place["caret"][1] <= place["bar"][0] + 1, f"{way}: caret {place['caret']} behind the bar {place['bar']}")
        check(place["scrolled"] == [0, 0], f"{way}: the page itself is scrolled {place['scrolled']}")
    typed("tern")
    say(f"   after turning {ev(DOC)[-16:]!r} {path}")


def looks():
    path = made("Looks", "before ")
    into()
    ev("void (window.sameScreen = true)")
    typed("osp")
    simctl("ui", DEVICE, "appearance", "dark")
    time.sleep(2)
    shot("dark")
    typed("rey")
    check("osprey" in ev(DOC).lower(), f"dark: {ev(DOC)!r}")
    simctl("ui", DEVICE, "content_size", "accessibility-large")
    time.sleep(3)
    shot("large")
    say("   large text", ev(PLACE))
    typed("tern")
    say("   after a letter", ev(PLACE))
    simctl("ui", DEVICE, "content_size", "large")
    simctl("ui", DEVICE, "appearance", "light")
    time.sleep(2)
    check(ev("window.sameScreen ?? false"), "the page started anew")
    say(f"   {ev(DOC)!r} {path}")


def leaves():
    path = made("Leaving", "before ")
    into()
    typed("osprey")
    s("POST", "/wda/pressButton", {"name": "home"})
    time.sleep(6)
    s("POST", "/wda/apps/activate", {"bundleId": BUNDLE})
    time.sleep(3)
    shot("back")
    say("   back in front", ev(PLACE), "keyboard", keyboard())
    check("osprey" in ev(DOC).lower(), f"back in front: {ev(DOC)!r}")
    if not keyboard():
        into()
    typed(" tern")
    say(f"   typed on: {ev(DOC)!r}")
    typed(" dunlin")
    s("POST", "/wda/pressButton", {"name": "home"})
    time.sleep(2)
    relaunch()
    held = until(20, lambda: ev(f"{WS}.noteText({json.dumps(path)})"))
    check("dunlin" in (held or "").lower(), f"after the app was ended the note holds {held!r}")
    say("   shown again:", ev(f"{WS}.active?.path"))


def bars():
    made("Bar", "one two")
    into()
    say("   buttons", ev("[...document.querySelectorAll('.orden-bar.docked button')].map((one) => one.getAttribute('aria-label'))"))
    typed(" three")
    before = ev(DOC)
    press(".orden-bar.docked button[aria-label=Undo]")
    time.sleep(0.5)
    say(f"   undo {before!r} -> {ev(DOC)!r}, keyboard {bool(keyboard())}")
    press(".orden-bar.docked button[aria-label=Redo]")
    time.sleep(0.5)
    check(ev(DOC) == before, f"redo gave {ev(DOC)!r}")
    where = keys()
    for _ in range(4):
        finger(key("\b", where))
    say(f"   four deletes: {ev(DOC)!r}")
    shot("bar")


def far():
    made("Long", "\n\n".join(f"paragraph {at} " + "heron " * 12 for at in range(60)))
    into()
    say("   at the end", ev(PLACE))
    shot("long-end")
    typed("zz\nyy")
    say("   typed", ev(PLACE))
    place = ev(PLACE)
    check(place["caret"] and place["bar"] and place["caret"][1] <= place["bar"][0] + 1, f"the caret is not seen: {place}")
    s("POST", "/actions", {"actions": [{"type": "pointer", "id": "f", "parameters": {"pointerType": "touch"}, "actions": [
        {"type": "pointerMove", "duration": 0, "x": 200, "y": 200}, {"type": "pointerDown", "button": 0},
        {"type": "pointerMove", "duration": 300, "x": 200, "y": 420}, {"type": "pointerUp", "button": 0}]}]})
    time.sleep(1.5)
    shot("long-dragged")
    say("   dragged", ev(PLACE), "keyboard", bool(keyboard()))


def relaunch():
    simctl("terminate", DEVICE, BUNDLE, check=False)
    with TURN:
        ASKED.clear()
    time.sleep(1)
    s("POST", "/wda/apps/launch", {"bundleId": BUNDLE})
    if not until(60, lambda: ev("!!window.ordenApp", 5)):
        raise RuntimeError("the page never answered")
    time.sleep(2)


APP = sys.argv[1]
BUNDLE = subprocess.run(["/usr/libexec/PlistBuddy", "-c", "Print CFBundleIdentifier", f"{APP}/Info.plist"], capture_output=True, text=True, check=True).stdout.strip()
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 8798), Bridge).serve_forever, daemon=True).start()
simctl("install", DEVICE, APP)
SESSION[0] = wda("POST", "/session", {"capabilities": {"alwaysMatch": {"bundleId": BUNDLE, "shouldWaitForQuiescence": False}}}, 120)["sessionId"]
s("POST", "/appium/settings", {"settings": {"waitForIdleTimeout": 0, "animationCoolOffTimeout": 0, "snapshotMaxDepth": 90}})
if not until(90, lambda: ev("!!window.ordenApp", 5)):
    shot("dead")
    say("the page never answered")
    sys.exit(1)
for step in (starts, words, enters, smart, links, menus, turns, looks, leaves, bars, far):
    say(f"== {step.__name__}")
    try:
        step()
    except Exception as gave:
        wrong(f"{step.__name__}: {type(gave).__name__}: {gave}")
        say(traceback.format_exc()[-900:])
        shot(f"gave-up-{step.__name__}")
        if not until(5, lambda: ev("!!window.ordenApp", 4)):
            relaunch()
crashed = [one for one in Path.home().glob("Library/Logs/DiagnosticReports/*.ips") if "Orden" in one.name or "Notes" in one.name]
for one in crashed:
    wrong(f"crashed: {one.name}")
    (SHOTS / one.name).write_bytes(one.read_bytes())
say(f"{len(WRONG)} wrong")
for one in WRONG:
    say(" -", one)
sys.exit(1 if WRONG else 0)
