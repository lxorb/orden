from __future__ import annotations
import json
import sys
from typing import Any
from native_app import Driven, Hand, box, middle, run, to_screen, waited

OURS = {
    "alert": "alert('asked')",
    "confirm": "told(Promise.resolve(confirm('asked')))",
    "prompt": "told(Promise.resolve(prompt('asked', 'x')))",
    "leave": "addEventListener('beforeunload', (e) => e.preventDefault()); location.reload()",
    "notify": "told(Notification.requestPermission())",
    "place": "navigator.geolocation.getCurrentPosition(() => say('answered'), () => say('answered'))",
    "clipboard": "told(navigator.clipboard.readText())",
    "midi": "told(navigator.requestMIDIAccess({ sysex: true }))",
    "windows": "told(getScreenDetails())",
    "fonts": "told(queryLocalFonts())",
    "idle": "told(IdleDetector.requestPermission())",
    "downloads": "for (const at of [1, 2, 3]) one(`<iframe src=/file${at}></iframe>`)",
}
THEIRS = {
    "print": "print()",
    "screen": "told(navigator.mediaDevices.getDisplayMedia({ video: true }))",
    "passkey": "told(navigator.credentials.get({ publicKey: { challenge: new Uint8Array(16), timeout: 60000 } }))",
    "file": "one('<input type=file>').showPicker()",
    "save": "told(showSaveFilePicker())",
    "folder": "told(showDirectoryPicker())",
    "colour": "one('<input type=color>').showPicker()",
    "date": "one('<input type=date>').showPicker()",
    "select": "one('<select><option>first<option>second<option>third</select>').showPicker()",
    "usb": "told(navigator.usb.requestDevice({ filters: [] }))",
    "serial": "told(navigator.serial.requestPort())",
    "hid": "told(navigator.hid.requestDevice({ filters: [] }))",
    "camera": "told(navigator.mediaDevices.getUserMedia({ video: true }))",
    "payment": "told(new PaymentRequest([{ supportedMethods: 'https://google.com/pay', data: {} }], { total: { label: 'asked', amount: { currency: 'CHF', value: '1' } } }).show())",
    "accounts": "told(navigator.credentials.get({ identity: { providers: [{ configURL: location.origin + '/accounts.json', clientId: 'asked' }] } }))",
}
ASKS = OURS | THEIRS
REFUSED_ON_A_MAC = ("usb", "serial", "hid")
PAGE = (
    "<!doctype html><title>asks</title><body style='margin:0;height:100vh;background:#00c800'><div id=room style='padding:20px'></div><script>"
    "const say = (kind, more) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, ...more }) }).catch(() => {});"
    "const told = (one) => one.then((got) => say('answered', { how: String(got) }), (e) => say('answered', { how: String(e) }));"
    "const one = (html) => { const room = document.getElementById('room'); room.insertAdjacentHTML('beforeend', html); return room.lastElementChild };"
    "addEventListener('pointerdown', () => say('pressed'));"
    "addEventListener('keydown', (e) => { say('key ' + e.key); if (e.key === 'q') { %s } });"
    "say('ready')</script>"
)
ASKED = "return [...document.querySelectorAll('.orden-screen.ask')].filter((one) => one.checkVisibility({ visibilityProperty: true })).map((one) => one.innerText.trim().slice(0, 120))"
REFUSE = "const one = [...document.querySelectorAll('.orden-screen.ask .orden-button')].find((button) => button.checkVisibility({ visibilityProperty: true })); const at = one?.getBoundingClientRect(); return at ? { x: at.x, y: at.y, width: at.width, height: at.height } : null"
def walk(app: Driven, args: Any) -> None:
    def page(asked: Any) -> tuple[int, dict[str, str], bytes]:
        name = asked.path[1:]
        if name.startswith("file") and name != "file":
            return 200, {"content-type": "application/octet-stream"}, b"a file"
        return 200, {"cache-control": "no-store"}, (PAGE % ASKS.get(name, "")).encode()
    site = app.site(page)
    site.url = site.url.replace("127.0.0.1", "localhost")
    app.start()
    hand = Hand()
    for name in args.asks.split(",") if args.asks else ASKS:
        since = len(site.said)
        app.front()
        tab = app.opened(site.url + name)
        if not site.heard("ready", since, 30):
            app.wrong.append(f"{name}: its page never said it was ready")
            continue
        spot = to_screen(app)(*middle(box(app, tab)))
        def reached() -> bool | None:
            hand.click(*spot)
            return site.heard("pressed", since, 1) or None
        if waited(reached, 5) is not True:
            app.wrong.append(f"{name}: a press did not reach its page")
            continue
        hand.tap("q")
        site.heard("key q", since)
        shows = waited(lambda: app.eval(ASKED) or None, 8 if name in OURS else 2) or []
        if name in OURS and len(shows) != 1:
            app.wrong.append(f"{name}: Orden asked nothing of its own; it shows {shows}")
        if sys.platform == "darwin" and name in REFUSED_ON_A_MAC and not site.heard("answered", since):
            app.wrong.append(f"{name}: was not refused and the page waits for ever")
        went = len(site.said)
        def alive() -> bool | None:
            hand.tap("Escape")
            hand.click(*spot)
            hand.tap("x")
            return site.heard("pressed", went, 1) and site.heard("key x", went, 1) or None
        if waited(alive, 15) is not True:
            app.wrong.append(f"{name}: the page takes no press and no key any more; it said {[one['kind'] for one in site.said[since:]]}, Orden shows {app.eval(ASKED)}")
        def answered() -> bool | None:
            if refuse := app.eval(REFUSE):
                hand.click(*to_screen(app)(*middle(refuse)))
            return not app.eval(ASKED) or None
        if waited(answered, 10) is not True:
            app.wrong.append(f"{name}: {app.eval(ASKED)} is still asked")
        print(name, "asked by Orden" if shows else "asked elsewhere or not at all", [one.get("how") for one in site.said[since:] if one["kind"] == "answered"], flush=True)
        app.eval(f"void orden.workspace.close({json.dumps(tab)}); return true", 10)
        if app.until(f"return !orden.workspace.tabs.some((one) => one.id === {json.dumps(tab)}) || null", 10) is not True:
            app.wrong.append(f"{name}: its tab did not close")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--asks", default=""))
