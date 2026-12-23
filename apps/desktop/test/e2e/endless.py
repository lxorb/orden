import re
import harness
from harness import Drive

DRIVE = Drive(__file__)
LOOP = "while (true) {}"
TEXT = "('a'.repeat(40) + '!')"
TRIED = """const slow = ['^(\\\\w+', '\\\\s?)+$'].join('')
const said = []
for (const run of [%s]) {
  try { run(); said.push('ran') } catch (error) { said.push(error.name) }
}
document.getElementById('%s').textContent = said.join(' ')"""
def tries(name: str, *runs: str) -> str:
    return TRIED % (", ".join(f"() => {one}" for one in runs), name)
BLOCKS = {
    "dial": (f"document.getElementById('dial').textContent = 'it began'\n{LOOP}", "it began"),
    "made": (tries("made", f"eval('{LOOP}')", "new Function('for (;;) {}')()", f"setTimeout('{LOOP}')"), " ".join(["EvalError"] * 3)),
    "pattern": ("document.getElementById('pattern').textContent = 'it ran'\n;/^(\\w+\\s?)+$/.test" + TEXT, "nothing yet"),
    "built": (
        tries("built", f"new RegExp(slow).test{TEXT}", f"{TEXT}.match(slow)", f"eval('/' + slow + '/').test{TEXT}"),
        " ".join(["SyntaxError"] * 3),
    ),
    "nested": (
        "const own = [...document.scripts].find((one) => !one.type && one !== document.currentScript"
        " && one.textContent.includes('orden-frame'))\n"
        "const child = document.createElement('iframe')\n"
        f"child.srcdoc = '<script type=\"text/plain\" id=\"orden-frame\">{LOOP}</' + 'script><script>'"
        " + own.textContent + '</' + 'script>'\n"
        "document.body.append(child)\n"
        "document.getElementById('nested').textContent = 'made a frame'",
        "made a frame",
    ),
    "reached": (
        "const inner = document.createElement('iframe')\ndocument.body.append(inner)\n"
        + tries("reached", f"inner.contentWindow.eval('{LOOP}')", f"new inner.contentWindow.RegExp(slow).test{TEXT}",
                "window[0].Function('for (;;) {}')()"),
        " ".join(["SecurityError"] * 3),
    ),
}
NOTE = "\n\n".join([
    "# Endless",
    f"```js\nconsole.log('started')\n{LOOP}\n```",
    *(
        f"The block {name}:\n\n<div id=\"{name}\">nothing yet</div>\n"
        + (f"<button onclick=\"{LOOP}\">press</button>\n" if name == "made" else "")
        + f"<script>\n{script}\n</script>"
        for name, (script, _) in BLOCKS.items()
    ),
    "The end.",
])
SHOW = """(words) => {
  const view = window.orden
  const at = view.state.doc.toString().indexOf(words)
  view.dispatch({ selection: { anchor: at }, effects: view.constructor.scrollIntoView(at, { y: 'center' }) })
  view.focus()
}"""
TYPED = """(words) => {
  const view = window.orden
  view.dispatch({ changes: { from: view.state.doc.length, insert: words } })
  return view.state.doc.toString().endsWith(words)
}"""
def policy() -> str:
    html = (harness.DIST / "index.html").read_text(encoding="utf-8")
    found = re.search(r'http-equiv="Content-Security-Policy"\s*content="([^"]*)"', html, re.IGNORECASE)
    if not found:
        raise SystemExit("the built index.html declares no policy to serve")
    return re.sub(r"\s+", " ", found.group(1)).strip()
def answers(page, engine: str, what: str) -> None:
    try:
        page.wait_for_function(TYPED, arg=f" typed {what}", timeout=5000)
    except Exception as gone:
        raise SystemExit(f"[{engine}] the app stopped answering {what}") from gone
def frame_of(page, name: str):
    for frame in page.frames[1:]:
        if frame.locator(f"#{name}").count():
            return frame
    return None
def drive(browser, engine: str, origin: str | None) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 900})
    DRIVE.open(page, origin=origin)
    DRIVE.seed(page, NOTE)
    DRIVE.open_note(page, "Endless")
    page.evaluate(SHOW, "console.log")
    page.keyboard.press("Control+Enter")
    page.locator(".orden-run-line", has_text="started").first.wait_for()
    answers(page, engine, "while the fence ran")
    page.locator(".orden-run-state", has_text=re.compile("tim", re.IGNORECASE)).first.wait_for(timeout=40000)
    page.locator('iframe[title="Orden runner"]').wait_for(state="detached")
    for name, (_, expected) in BLOCKS.items():
        page.evaluate(SHOW, f"The block {name}")
        card = page.locator(f".embed-html[data-srcdoc*='id=\"{name}\"']")
        card.scroll_into_view_if_needed()
        card.click()
        page.wait_for_timeout(2500)
        answers(page, engine, f"after the block {name}")
        frame = frame_of(page, name)
        said = frame.locator(f"#{name}").text_content() if frame else None
        DRIVE.check(said == expected, f"[{engine}] the block {name} says {said!r}, not {expected!r}")
        if name == "made" and frame:
            frame.locator("button").click()
            page.wait_for_timeout(1000)
            answers(page, engine, "after the button with a handler that never ends")
    DRIVE.shot(page, engine)
    page.context.close()
def main() -> int:
    with DRIVE.session(playwright=True) as play:
        DRIVE.header("Content-Security-Policy", policy())
        for engine in ("chrome", "webkit"):
            origin = DRIVE.server.origin("127.0.0.1") if engine == "webkit" and DRIVE.server else None
            browser = DRIVE.browser(play) if engine == "chrome" else harness.answering(play.webkit.launch())
            try:
                drive(browser, engine, origin)
            except (SystemExit, Exception) as gave:
                DRIVE.wrong(f"[{engine}] {gave}")
            finally:
                browser.close()
    return DRIVE.verdict("code that never ends never takes the app with it")
raise SystemExit(main())
