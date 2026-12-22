import http.server
import json
import re
import time
from typing import Any
from playwright.sync_api import Browser, BrowserContext, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
WS = "window.ordenApp.workspace"
TAKEN_WITHIN = 30
HANG = """(path) => { import('/src/lib/platform/src/api.ts').then(({ oneWriteAt }) => oneWriteAt(path, () => new Promise(() => undefined))).catch(() => undefined) }"""
DISK = "(p) => import('/src/lib/platform/src/api.ts').then(({ readText }) => readText(p))"
WAITING = "()=>!!document.querySelector('[role=status][aria-label=\"Waiting for another window\"]')"
API = "'/src/lib/platform/src/api.ts'"
WRITE = f"([p, w]) => import({API}).then(({{ invoke }}) => invoke('write_note', {{ path: p, content: w }}))"
TRASH = f"(p) => import({API}).then(({{ invoke }}) => invoke('trash_item', {{ path: p, kind: 'note' }}))"
TRASHED = f"() => import({API}).then(({{ invoke }}) => invoke('list_trash')).then((all) => all.map((one) => one.name))"
STUCK_SAVING_TRASH = f"""(p) => {{
  const stringify = JSON.stringify
  JSON.stringify = function (value, ...rest) {{
    if (Array.isArray(value) && value.some((one) => one && one.trashedAt !== undefined)) {{
      JSON.stringify = stringify
      debugger
    }}
    return stringify.call(this, value, ...rest)
  }}
  import({API}).then(({{ invoke }}) => void invoke('trash_item', {{ path: p, kind: 'note' }}))
}}"""
class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return
    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors()
        self.end_headers()
    def do_GET(self) -> None:  # noqa: N802
        raw = json.dumps({"data": [{"id": "fake-small", "name": "Fake Small", "context_length": 32000}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)
    def do_POST(self) -> None:  # noqa: N802
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode(errors="replace")
        asked = (re.findall(r"Asked in [AB]", body) or ["nothing"])[-1]
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        try:
            time.sleep(40 if asked == "Asked in A" else 1)
            for event in ({"choices": [{"delta": {"content": f"Answer to {asked}."}}]}, {"choices": [{"delta": {}, "finish_reason": "stop"}]}):
                self.wfile.write(f"data: {json.dumps({'model': 'fake-small', **event})}\n\n".encode())
                self.wfile.flush()
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except OSError:
            pass
SETUP = """async (base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
  return made.id
}"""
SEED = """async (provider) => {
  const chat = await window.ordenApp.aiChats()
  const { writeThread } = await import('/src/lib/ai-chat/src/chat/threads.ts')
  const space = chat.space || chat.spaces[0]
  const now = Date.now()
  await writeThread({ id: 'stuck', space, title: 'Herons', provider, model: 'fake-small', effort: 'medium', mode: 'ask',
    turns: [{ id: 'u1', role: 'you', at: now - 2000, parts: [], draft: { text: 'Where do herons sleep?', attachments: [] } },
            { id: 'm1', role: 'model', at: now - 1000, parts: [{ kind: 'text', text: 'In trees.' }] }],
    usage: { input: 0, output: 0 }, created: now - 3000, updated: now - 1000 })
  return space
}"""
CHATS = "typeof window.ordenApp?.aiChats === 'function'"
OPEN = "async () => { const chat = await window.ordenApp.aiChats(); await chat.openThread('stuck', false); return chat.thread?.title }"
ASK = "async (words) => (await window.ordenApp.aiChats()).send(words)"
WORKING = "async () => (await window.ordenApp.aiChats()).working('stuck')"
SHOWN = "async () => JSON.stringify((await window.ordenApp.aiChats()).thread?.turns ?? [])"
STORED = """async (space) => { const { readThread } = await import('/src/lib/ai-chat/src/chat/threads.ts'); const t = await readThread(space, 'stuck'); return t ? t.turns.map((turn) => turn.role === 'you' ? 'you' : 'model:' + turn.parts.map((part) => part.text || '').join('')) : null }"""
def type_in(page: Page, words: str) -> None:
    page.bring_to_front()
    page.locator(".cm-content").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type(words, delay=2)
def on_disk(page: Page, path: str) -> str:
    return page.evaluate(DISK, path) or ""
def paused(page: Page, ctx: BrowserContext) -> Any:
    cdp = ctx.new_cdp_session(page)
    stops: list[object] = []
    cdp.on("Debugger.paused", lambda event: stops.append(event))
    cdp.send("Debugger.enable")
    return cdp, stops
def trash(a: Page, b: Page, ctx: BrowserContext) -> None:
    root = a.evaluate(f"()=>{WS}.activeSpace.root")
    mine, theirs = f"{root}/Trash A.md", f"{root}/Trash B.md"
    a.evaluate(WRITE, [mine, "from A"])
    a.evaluate(WRITE, [theirs, "from B"])
    cdp, stops = paused(a, ctx)
    a.evaluate(STUCK_SAVING_TRASH, mine)
    for _ in range(100):
        if stops:
            break
        b.wait_for_timeout(100)
    if not stops:
        wrong("A never stopped between reading and writing the trash")
        return
    began = time.time()
    b.evaluate(TRASH, theirs)
    took = time.time() - began
    say(f"B put its note in the trash {took:.0f}s after A got stuck saving the trash")
    if took > TAKEN_WITHIN:
        wrong(f"B waited {took:.0f}s on A stuck saving the trash")
    cdp.send("Debugger.resume")
    cdp.send("Debugger.disable")
    wait_for(b, f"async ()=>(await ({TRASHED})()).includes('Trash A.md')", "A's delete lands", patience=60)
    names = sorted(b.evaluate(TRASHED))
    say(f"in the trash: {names}")
    for name in ("Trash A.md", "Trash B.md"):
        if names.count(name) != 1:
            wrong(f"{name} is in the trash {names.count(name)} times: {names}")
def answer(browser: Browser) -> None:
    ctx = DRIVE.context(browser, viewport={"width": 1200, "height": 800})
    a = ctx.new_page()
    a.on("pageerror", lambda error: wrong(f"page error in A: {error}"))
    DRIVE.open(a)
    provider = a.evaluate(SETUP, DRIVE.side(Model))
    a.keyboard.press("Control+Shift+A")
    a.wait_for_function(CHATS)
    space = a.evaluate(SEED, provider)
    b = ctx.new_page()
    b.on("pageerror", lambda error: wrong(f"page error in B: {error}"))
    DRIVE.open(b)
    b.keyboard.press("Control+Shift+A")
    b.wait_for_function(CHATS)
    say(f"A opened {a.evaluate(OPEN)!r}, B opened {b.evaluate(OPEN)!r}")
    a.evaluate(ASK, "Asked in A")
    asked = time.time()
    wait_for(b, WORKING, "B shows A answering", patience=30)
    b.wait_for_timeout(3_000)
    if not b.evaluate(WORKING):
        wrong("B stopped showing A's answer while A was alive")
    cdp, _ = paused(a, ctx)
    cdp.send("Debugger.pause")
    began = time.time()
    wait_for(b, f"async ()=>!(await ({WORKING})())", "B stops showing the answer of a stuck A", patience=TAKEN_WITHIN)
    say(f"B stopped showing A's answer {time.time() - began:.0f}s after A got stuck")
    b.evaluate(ASK, "Asked in B")
    wait_for(b, f"async ()=>(await ({SHOWN})()).includes('Answer to Asked in B.') && !(await ({WORKING})())", "B answers its own question", patience=30)
    a.wait_for_timeout(max(0, 45 - (time.time() - asked)) * 1000)
    cdp.send("Debugger.resume")
    cdp.send("Debugger.disable")
    wait_for(a, f"async ()=>(await ({SHOWN})()).includes('Answer to Asked in B.') && !(await ({WORKING})())", "A takes in B's answer and stops", patience=60)
    a.wait_for_timeout(3_000)
    told = a.evaluate(STORED, space)
    say(f"stored: {told}")
    if not told or told.count("you") != 3:
        wrong(f"a question was lost: {told}")
    if told and told.count("model:Answer to Asked in B.") != 1:
        wrong(f"B's question was not answered once: {told}")
    if told and any("Asked in A" in one for one in told):
        wrong(f"the stuck window wrote its answer over the chat: {told}")
    ctx.close()
def drive(browser: Browser) -> None:
    ctx = DRIVE.context(browser, viewport={"width": 1200, "height": 800})
    a = ctx.new_page()
    a.on("pageerror", lambda error: wrong(f"page error in A: {error}"))
    DRIVE.open(a)
    path = f"{a.evaluate(f'()=>{WS}.activeSpace.root')}/Both.md"
    DRIVE.seed(a, "# Both\n\nbase line\n")
    DRIVE.open_note(a, "Both")
    b = ctx.new_page()
    b.on("pageerror", lambda error: wrong(f"page error in B: {error}"))
    b.goto(a.url)
    DRIVE.ready(b)
    wait_for(b, f"()=>{WS}.files.some(f=>f.name.startsWith('Both'))", "the list")
    DRIVE.open_note(b, "Both")
    a.evaluate(HANG, path)
    a.wait_for_timeout(300)
    type_in(b, "FROM-B ")
    DRIVE.waited(b, WAITING, "B shows it waits for A", patience=20)
    b.wait_for_timeout(20_000)
    if "FROM-B" in on_disk(b, path):
        wrong("B wrote while A, alive, held the file")
    type_in(b, "MORE ")
    if "MORE" not in b.evaluate(f"()=>{WS}.active.note.latest"):
        wrong("B froze while it waited")
    say("B waits for A while A is alive, and still takes words")
    cdp = ctx.new_cdp_session(a)
    cdp.send("Debugger.enable")
    cdp.send("Debugger.pause")
    began = time.time()
    wait_for(b, f"async ()=>((await ({DISK})({json.dumps(path)})) ?? '').includes('FROM-B MORE')", "B saves past a stuck A", patience=TAKEN_WITHIN)
    say(f"B saved {time.time() - began:.0f}s after A got stuck")
    DRIVE.waited(b, f"()=>!({WAITING})()", "B stops showing it waits")
    cdp.send("Debugger.resume")
    cdp.send("Debugger.disable")
    type_in(a, "FROM-A ")
    wait_for(a, f"()=>{WS}.active.note.latest.includes('FROM-B MORE')", "A takes in what B saved while it was stuck", patience=30)
    wait_for(b, f"()=>{WS}.active.note.latest.includes('FROM-A')", "B hears A", patience=30)
    type_in(b, "LAST ")
    wait_for(a, f"()=>{WS}.active.note.latest.includes('LAST')", "A hears B again", patience=30)
    wait_for(a, f"()=>!{WS}.active.note.dirty", "A clean")
    wait_for(b, f"()=>!{WS}.active.note.dirty", "B clean")
    disk = on_disk(b, path)
    for token in ("FROM-A", "FROM-B", "MORE", "LAST", "base line"):
        if disk.count(token) != 1:
            wrong(f"{token} is on the disk {disk.count(token)} times: {disk!r}")
    say(f"on the disk: {disk!r}")
    trash(a, b, ctx)
    ctx.close()
    answer(browser)
raise SystemExit(DRIVE.run(drive))
