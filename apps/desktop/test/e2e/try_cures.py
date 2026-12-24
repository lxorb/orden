import json
import sys
import time
from typing import Any
import phone_kit
from phone_kit import adb, keys_come, there, until

N: Any = sys.modules["__main__"]
WS = "window.ordenApp.workspace"
DOC = f"({WS}.active?.doc ?? null)"
def key(code: int) -> None:
    adb("shell", "input", "keyevent", str(code))
def keyed(words: str) -> None:
    adb("shell", "input", "text", words.replace(" ", "%s"))
def made(title: str, body: str) -> str:
    N.shows(N.SPACE)
    page = N.PHONE.page
    page.evaluate(f"{WS}.noteFrom({json.dumps(f'# {title}' + chr(10) * 2 + body)}, {WS}.activeSpace.root).then((path) => {WS}.openEntry(path))")
    page.wait_for(f"{WS}.active?.path?.endsWith({json.dumps(f'/{title}.md')}) && {there('.cm-content')}", f"{title} open")
    page.evaluate(f"{WS}.closePanel()")
    time.sleep(1)
    return str(page.evaluate(f"{WS}.active.path"))
def at_end(what: str) -> None:
    page = N.PHONE.page
    put = "(() => { const view = window.orden; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true }) })()"
    page.evaluate(put)
    if keys_come(4) is None:
        across, down = phone_kit.screen()
        page.touch(across // 2, down // 2, "the note")
        if keys_come(15) is None:
            raise SystemExit(f"{what}: the keyboard never came up")
        page.evaluate(put)
    time.sleep(0.5)
def fingers() -> dict[str, tuple[int, int]]:
    across, _ = phone_kit.screen()
    top = phone_kit.keys_top()
    if top is None:
        raise SystemExit("no keyboard to tap on")
    first = 66 if top < 380 else 18
    rows = {"qwertyuiop": (0, first), "asdfghjkl": (0.05, first + 48), "zxcvbnm": (0.15, first + 96)}
    where = {letter: (int((lead + (1 - 2 * lead) * (at + 0.5) / len(row)) * across), top + down) for row, (lead, down) in rows.items() for at, letter in enumerate(row)}
    where[" "] = (int(across * 0.5), top + first + 144)
    where["\n"] = (int(across * 0.92), top + first + 144)
    where["\b"] = (int(across * 0.92), top + first + 96)
    return where
def tapped(word: str, where: dict[str, tuple[int, int]]) -> None:
    adb("shell", "; ".join(f"input tap {x} {y}" for x, y in (where[letter] for letter in word)))
def capitals_and_corrections() -> None:
    page = N.PHONE.page
    made("Capitals", "")
    at_end("capitals")
    where = fingers()
    N.PHONE.shot("capitals-keyboard")
    tapped("heron ", where)
    tapped("teh ", where)
    tapped("reed\n", where)
    tapped("stork ", where)
    time.sleep(1)
    said = page.evaluate("window.orden.state.doc.toString()")
    N.PHONE.say(f"   fingers wrote {said!r}")
    N.check("Heron" in said, f"no capital at the start of a note: {said!r}")
    N.PHONE.shot("capitals")
def rows(name: str, write: Any, count: int = 40) -> None:
    page = N.PHONE.page
    made(name, "")
    at_end(name)
    where = fingers()
    page.evaluate("""(() => {
      window.told = []
      const say = (event) => window.told.push([Math.round(performance.now()), event.type, event.key ?? event.inputType, event.isComposing, event.cancelable, event.isTrusted].join(' '))
      for (const type of ['keydown', 'beforeinput', 'compositionend', 'input']) document.addEventListener(type, say, true)
      return true
    })()""")
    bad = 0
    for at in range(count):
        page.evaluate("window.told.length = 0")
        before = page.evaluate("window.orden.state.doc.lines")
        write(where, at)
        time.sleep(0.5)
        after = page.evaluate("window.orden.state.doc.lines")
        if after != before + 1:
            bad += 1
            N.PHONE.say(f"   {name} {at}: {before} lines became {after}, {page.evaluate('window.orden.state.doc.toString().slice(-24)')!r}, {page.evaluate('window.told.slice(-14)')}")
            N.PHONE.shot(f"{name}-{at}")
        elif at == 1:
            N.PHONE.say(f"   {name} {at}: a right one, {page.evaluate('window.told.slice(-10)')}")
    N.PHONE.say(f"   {name}: {bad} of {count} wrong")
def enters_by_finger() -> None:
    rows("Thumb rows", lambda where, _at: tapped("heron\n", where))
def enters_by_key() -> None:
    def write(_where: Any, at: int) -> None:
        keyed(f"r{at}")
        key(66)
    rows("Key rows", write, 200)
CODES = {" ": 62, "\n": 66, "\b": 67, **{chr(97 + at): 29 + at for at in range(26)}, **{str(at): 7 + at for at in range(10)}}
def one_burst(words: str) -> None:
    adb("shell", "input keyevent " + " ".join(str(CODES[one]) for one in words))
def meant(words: str) -> str:
    out = ""
    for one in words:
        out = out[:-1] if one == "\b" else out + one
    return out
def compared(name: str, words: str) -> None:
    said = N.PHONE.page.evaluate(DOCUMENT)
    body = said.split("\n\n", 1)[1] if said.startswith("# ") else said
    same = body.lower() == meant(words)
    N.PHONE.say(f"   {name}: {body.count(chr(10))} new lines of {meant(words).count(chr(10))}, {'the same letter for letter' if same else repr(body)}")
    N.check(same, f"{name} came out otherwise")
    N.PHONE.shot(name)
def bursts_by_key() -> None:
    made("Burst rows", "")
    at_end("burst rows")
    for block in range(10):
        one_burst("".join(f"r{block * 20 + at}\n" for at in range(20)))
    time.sleep(3)
    compared("Burst rows", "".join(f"r{at}\n" for at in range(200)))
def a_long_paragraph() -> None:
    lines = "".join(f"reeds by the water\n{'x' + chr(8) if at % 3 == 0 else ''}{chr(10) if at % 5 == 0 else ''}" for at in range(30))
    for name in ("Fast keys", "Fast thumb"):
        made(name, "")
        at_end(name)
        if name == "Fast keys":
            one_burst(lines)
        else:
            where = fingers()
            began = time.time()
            for line in lines.splitlines(True):
                tapped(line, where)
            N.PHONE.say(f"   {len(lines)} taps in {time.time() - began:.0f} s")
        time.sleep(3)
        compared(name, lines)
def enters_at_once() -> None:
    rows("Fast rows", lambda _where, at: adb("shell", f"input text r{at} & input keyevent 66; wait"))
def another_device_writes_on() -> None:
    server = N.Server(N.SEEDED["token"], N.SEEDED["space"])
    path = made("Chorus", "anchor\n\nmine: ")
    page = N.PHONE.page
    if not until(240, lambda: "Chorus.md" in server.listed(), 2):
        raise SystemExit("the note never reached the server")
    at_end("chorus")
    typed = ""
    for turn in range(6):
        for letter in "sanderling"[: 4 + turn]:
            keyed(letter)
            typed += letter
        said = server.does("edit", "Chorus", f"other{turn}z", "")
        for letter in "dunlin":
            keyed(letter)
            typed += letter
        N.PHONE.say(f"   {said}: {page.evaluate(DOC)!r}")
    time.sleep(8)
    doc = page.evaluate(DOC)
    N.check(f"mine: {typed}" in doc, f"letters typed while another device writes came out as {doc!r}, not {typed!r}")
    def same() -> bool:
        return server.files().get("Chorus.md", "").strip() == (page.evaluate(f"{WS}.noteText({json.dumps(path)})") or "").strip()
    N.check(until(60, same, 3), f"the server holds {server.files().get('Chorus.md')!r}")
def menu_keeps_clear() -> None:
    N.heron()
    page = N.PHONE.page
    at = page.evaluate("(() => { const view = window.orden, box = view.coordsAtPos(view.state.doc.toString().indexOf('stands') + 3); return [box.left, (box.top + box.bottom) / 2].map((one) => String(Math.round(one * devicePixelRatio))) })()")
    adb("shell", "input", "swipe", at[0], at[1], at[0], at[1], "900")
    page.shows(".menu", "the menu of a held word", 10)
    time.sleep(1)
    N.PHONE.shot("held-word-menu")
    top, bottom, inset, tall = page.evaluate("(() => { const box = document.querySelector('.menu').getBoundingClientRect(); return [box.top, box.bottom, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-top')), innerHeight] })()")
    N.check(top >= inset, f"the menu starts at {top}, the status bar ends at {inset}")
    N.PHONE.say(f"   the menu stands from {top} to {bottom} of {tall}, the status bar ends at {inset}")
    N.PHONE.back()
def words_typed_as_the_system_changes() -> None:
    path = made("Changing", "before ")
    at_end("changing")
    colours = json.dumps({"android.theme.customization.system_palette": "21B521", "android.theme.customization.color_source": "preset"})
    keyed("osp")
    adb("shell", f"settings put secure theme_customization_overlay_packages '{colours}'")
    time.sleep(4)
    if not N.PHONE.lives():
        N.wrong("the colours built the screen anew")
        N.PHONE.reconnect()
    keyed("rey")
    time.sleep(2)
    held = N.PHONE.page.evaluate(f"{WS}.noteText({json.dumps(path)})")
    N.check("osprey" in (held or ""), f"the word does not go on: {held!r}")
def ended_right_after_a_word() -> None:
    path = made("Ended", "before ")
    at_end("ended")
    keyed("osprey")
    N.PHONE.home()
    adb("shell", f"am start -W -f 0x10008000 -n {N.PHONE.package}/{phone_kit.ACTIVITY}")
    N.PHONE.reconnect()
    N.PHONE.page.wait_for(f"{WS}.active !== null", "a note shown again", 20)
    held = N.PHONE.page.evaluate(f"{WS}.noteText({json.dumps(path)})")
    N.check("osprey" in (held or ""), f"the last word is lost: {held!r}")
    N.PHONE.shot("ended")
def a_live_page_goes_with_its_screen() -> None:
    path = made("Relaunched", "before ")
    at_end("relaunched")
    keyed("osprey")
    time.sleep(1)
    N.PHONE.page.evaluate("void (window.sameScreen = true)")
    adb("shell", "settings put secure font_weight_adjustment 300")
    time.sleep(6)
    N.PHONE.reconnect()
    page = N.PHONE.page
    N.check(not page.evaluate("window.sameScreen ?? false"), "the bold text built no screen anew, so nothing is shown")
    page.wait_for(f"{WS}.active !== null", "a note shown again", 20)
    N.check(page.evaluate(f"{WS}.active?.path") == path, f"another note is shown: {page.evaluate(f'{WS}.active?.path')}")
    held = page.evaluate(f"{WS}.noteText({json.dumps(path)})")
    N.check("osprey" in (held or ""), f"the last word is lost: {held!r}")
    import urllib.request
    said = json.loads(N.harness.opened(urllib.request.Request("http://127.0.0.1:9222/json"), timeout=5))
    pages = [one for one in said if one.get("type") == "page"]
    N.check(len(pages) == 1, f"{len(pages)} pages live")
    N.PHONE.shot("relaunched")
    adb("shell", "settings put secure font_weight_adjustment 0")
    time.sleep(6)
    N.PHONE.reconnect()
def asked_for() -> str:
    lines = [one.strip() for one in adb("shell", "dumpsys", "input_method", check=False).splitlines() if "inputType=" in one]
    return " / ".join(sorted(set(lines)))[:400]
def spot(line: int) -> list[int]:
    return N.PHONE.page.evaluate(f"(() => {{ const view = window.orden, box = view.coordsAtPos(view.state.doc.line({line}).to); return [Math.round((box.left + 6) * devicePixelRatio), Math.round((box.top + box.bottom) / 2 * devicePixelRatio)] }})()")
def code_gets_plain_letters() -> None:
    page = N.PHONE.page
    N.PHONE.say(f"   {page.evaluate('[navigator.userAgent, typeof EditContext, typeof window.orden]')}")
    made("Code", "words here\n\n```\na\n\n```\n\nmore words\n")
    at_end("code")
    attrs = "['autocapitalize', 'autocorrect', 'inputmode'].map((one) => window.orden.contentDOM.getAttribute(one))"
    N.PHONE.say(f"   prose {page.evaluate(attrs)} {asked_for()}")
    where = fingers()
    for how in ("touch", "caret"):
        if how == "touch":
            x, y = spot(6)
            adb("shell", "input", "tap", str(x), str(y))
        else:
            page.evaluate("window.orden.dispatch({ selection: { anchor: window.orden.state.doc.line(5).to } })")
        time.sleep(1.5)
        N.PHONE.say(f"   code by {how} {page.evaluate(attrs)} {page.evaluate('window.orden.state.doc.lineAt(window.orden.state.selection.main.head).number')} {asked_for()}")
        N.PHONE.shot(f"code-{how}")
        tapped("teh reed\n", where)
        time.sleep(1)
        N.PHONE.say(f"   {page.evaluate('window.orden.state.doc.toString()')!r}")
        if how == "touch":
            page.evaluate("window.orden.dispatch({ selection: { anchor: window.orden.state.doc.length } })")
            time.sleep(1.5)
            N.PHONE.say(f"   prose again {page.evaluate(attrs)} {asked_for()}")
            tapped("reed ", where)
            time.sleep(1)
    said = page.evaluate("window.orden.state.doc.toString()")
    N.check("teh reed\n" in said and "Teh" not in said.split("```")[1], f"code was corrected: {said!r}")
    N.check("Reed" in said.split("```")[2], f"prose after code has no capital: {said!r}")
    N.PHONE.shot("code")
def deletes_in_a_word() -> None:
    page = N.PHONE.page
    made("Deletes", "brown row")
    at_end("deletes")
    where = fingers()
    for how in ("finger", "key"):
        for behind in (1, 2, 3):
            page.evaluate(f"window.orden.dispatch({{ changes: {{ from: 0, to: window.orden.state.doc.length, insert: 'brown row' }}, selection: {{ anchor: {9 - behind} }} }})")
            time.sleep(0.6)
            tapped("\b", where) if how == "finger" else key(67)
            time.sleep(0.6)
            wanted = "brown row"[: 8 - behind] + "brown row"[9 - behind :]
            said = page.evaluate("[window.orden.state.doc.toString(), window.orden.state.selection.main.head]")
            N.PHONE.say(f"   {how} {behind}: {said}")
            N.check(said[0] == wanted, f"{how}: a delete {behind} before the end gave {said}")
def code_begun_in_a_word() -> None:
    page = N.PHONE.page
    for name, put in (("Grave", None), ("Ticks", "``"), ("Sum", "$$")):
        made(name, "")
        at_end(name)
        where = fingers()
        tapped("heron ", where)
        time.sleep(0.6)
        if put is None:
            key(68)
        else:
            page.evaluate(f"(() => {{ const view = window.orden, at = view.state.selection.main.head; view.dispatch({{ changes: {{ from: at, insert: {json.dumps(put)} }}, selection: {{ anchor: at + 1 }} }}) }})()")
        time.sleep(0.6)
        said = [page.evaluate(DOCUMENT)]
        for letter in "teh reed":
            tapped(letter, where)
            time.sleep(0.12)
            said.append(page.evaluate(DOCUMENT))
        time.sleep(0.6)
        doc = page.evaluate(DOCUMENT)
        N.PHONE.say(f"   {name}: {doc!r} {asked_for()[-160:]} {said}")
        N.check("teh reed" in doc and "Teh" not in doc, f"{name}: code begun in a word came out as {doc!r}")
        N.PHONE.shot(f"begun-{name}")
DOCUMENT = "window.orden.state.doc.toString()"
GAP = """(() => {
  const { focusNode, focusOffset } = getSelection(), range = document.createRange()
  range.setStart(focusNode, Math.max(0, focusOffset - 1))
  range.setEnd(focusNode, focusOffset)
  const caret = range.getBoundingClientRect(), bar = document.querySelector('.orden-bar.docked').getBoundingClientRect()
  return [Math.round(bar.top - caret.bottom), Math.round(caret.top), Math.round(caret.bottom), Math.round(bar.top), Math.round(bar.height), window.orden.scrollDOM.scrollTop, getComputedStyle(focusNode.parentElement).fontSize, focusNode.data?.slice(0, 20), innerHeight, window.ordenApp.viewport.height]
})()"""
def letters_grow() -> None:
    page = N.PHONE.page
    for name, body, line in (("Plain", "\n\n".join(f"line {at}" for at in range(30)), None), ("Low", "\n\n".join(f"line {at}" for at in range(30)), 9), ("Short", "one\n\ntwo\n\nthree\n\nfour", None)):
        made(name, body)
        at_end(name)
        if line:
            page.evaluate(f"(() => {{ const view = window.orden; view.scrollDOM.scrollTop = 0; view.dispatch({{ selection: {{ anchor: view.state.doc.line({line}).to }}, scrollIntoView: true }}) }})()")
        keyed("s")
        time.sleep(1)
        N.PHONE.say(f"   {name} before {page.evaluate(GAP)}")
        for scale in ("1.3", "2.0", "1.0"):
            adb("shell", "settings", "put", "system", "font_scale", scale)
            time.sleep(4)
            now = page.evaluate(GAP)
            N.PHONE.say(f"   {name} at {scale}: {now}")
            N.check(now[0] >= 0, f"{name} at {scale}: the caret stands {-now[0]} px behind the bar")
            N.PHONE.shot(f"letters-{name}-{scale}")
def tries() -> None:
    for step in (letters_grow,):
        try:
            N.PHONE.step(step)
        except Exception as gave:
            N.wrong(f"{step.__name__} broke: {type(gave).__name__} {gave}")
            N.PHONE.again()
