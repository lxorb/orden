from __future__ import annotations
import ctypes
import json
from native_app import Driven, Hand, paced, run, to_screen, waited
from probe_app import main_window, refuse_updating

INTERNATIONAL = "00020409"
LANGUAGE = 0x0050
ACCENTED = "\u00e9\u00e9"
HEARD = """
window.__heard = []
for (const type of ['keydown', 'beforeinput', 'compositionstart', 'compositionend'])
  addEventListener(type, (e) => __heard.push(`${type}:${e.key ?? e.data}`), true)
const field = document.createElement('input')
field.id = 'dead-keys-field'
field.style.cssText = 'position:fixed;left:40%;top:40%;width:240px;height:40px;z-index:2147483647;font-size:20px'
document.body.append(field)
return true
"""
FIELD = """
const field = document.getElementById('dead-keys-field')
field.value = ''
const r = field.getBoundingClientRect()
return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
"""
LINE = """
const line = [...document.querySelectorAll('.cm-content .cm-line')].find((one) => one.textContent.includes('Keyline'))
if (!line) return null
const r = line.getBoundingClientRect()
return { x: r.x + r.width + 4, y: r.y + r.height / 2 }
"""
SPOTS = {"field": (FIELD, "#dead-keys-field"), "note": (LINE, ".cm-content")}
def layout(hwnd: int, name: str) -> bool:
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.LoadKeyboardLayoutW.restype = user32.GetKeyboardLayout.restype = ctypes.c_void_p
    wanted = user32.LoadKeyboardLayoutW(name, 1)
    user32.PostMessageW(hwnd, LANGUAGE, 0, ctypes.c_void_p(wanted))
    return bool(waited(lambda: user32.GetKeyboardLayout(user32.GetWindowThreadProcessId(hwnd, None)) == wanted, 5))
def walk(app: Driven, _: object) -> None:
    refuse_updating(app.exe)
    app.start()
    hand = Hand()
    note = app.eval("const ws = orden.workspace; ws.openBlank('Dead', '# Dead\\n\\nKeyline'); return ws.activeTabId")
    if app.until("return !!document.querySelector('.cm-content .cm-line') || null") is not True:
        raise SystemExit(f"no note was opened: {note}")
    app.eval(HEARD)
    texts = {
        "note": f"return orden.workspace.tabs.find((one) => one.id === {json.dumps(note)})?.doc ?? ''",
        "field": "return document.getElementById('dead-keys-field').value",
    }
    def typed(where: str, keys: list[str], wanted: str) -> str | None:
        app.front()
        spot, inside = SPOTS[where]
        at = app.until(spot)
        if not isinstance(at, dict):
            raise SystemExit(f"no {where} to click: {at}")
        hand.click(*to_screen(app)(at["x"], at["y"]))
        if app.until(f"return document.hasFocus() && !!document.activeElement?.matches({json.dumps(inside)})", 10) is not True:
            raise SystemExit(f"a click did not put the keyboard in the {where}")
        app.eval("__heard.length = 0; return true")
        for one in paced(len(keys), 0.1):
            hand.tap(keys[one])
        landed = waited(lambda: str(app.eval(texts[where])).endswith(wanted), 5)
        said = str(app.eval(texts[where]))
        print(f"{keys} in the {where}: {said!r}; heard {app.eval('return __heard')}", flush=True)
        return None if landed else said
    if said := typed("note", ["x"], "Keylinex"):
        app.wrong.append(f"a plain x did not land in the note: {said!r}")
    if not layout(main_window(app.pid), INTERNATIONAL):
        raise SystemExit("the app's thread did not take the US-International layout")
    for where in ("field", "note", "note", "field", "note"):
        said = typed(where, ["apostrophe", "e"] * 2, ACCENTED)
        if said is not None:
            app.wrong.append(f"the dead key did not compose in the {where}: {said!r}")
if __name__ == "__main__":
    run(walk)
