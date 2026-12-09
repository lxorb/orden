import http.server
import json
import threading
import time
from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__, dev=True)
say, wrong = DRIVE.say, DRIVE.wrong
class Model(http.server.BaseHTTPRequestHandler):
    held = threading.Lock()
    now = 0
    most = 0
    pause = 1.5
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
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        with Model.held:
            Model.now += 1
            Model.most = max(Model.most, Model.now)
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        try:
            time.sleep(Model.pause)
            for event in ({"choices": [{"delta": {"content": "Herons sleep standing."}}]}, {"choices": [{"delta": {}, "finish_reason": "stop"}]}):
                self.wfile.write(f"data: {json.dumps({'model': 'fake-small', **event})}\n\n".encode())
                self.wfile.flush()
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except OSError:
            pass
        finally:
            with Model.held:
                Model.now -= 1
SETUP = """
async (base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
  return made.id
}
"""
SEED = """async (provider) => {
  const chat = await window.ordenApp.aiChats()
  const { writeThread } = await import('/src/lib/ai-chat/src/chat/threads.ts')
  const space = chat.space || chat.spaces[0]
  const now = Date.now()
  await writeThread({ id: 'twin', space, title: 'Herons', provider, model: 'fake-small', effort: 'medium', mode: 'ask',
    turns: [{ id: 'u1', role: 'you', at: now - 2000, parts: [], draft: { text: 'Where do herons sleep?', attachments: [] } },
            { id: 'm1', role: 'model', at: now - 1000, parts: [{ kind: 'text', text: 'In trees.' }] }],
    usage: { input: 0, output: 0 }, created: now - 3000, updated: now - 1000 })
  return space
}"""
CHATS = "typeof window.ordenApp?.aiChats === 'function'"
OPEN = """async () => { const chat = await window.ordenApp.aiChats(); await chat.openThread('twin', false); return chat.thread?.title }"""
STORED = """async (space) => { const { readThread } = await import('/src/lib/ai-chat/src/chat/threads.ts'); const t = await readThread(space, 'twin'); return t ? { title: t.title, pinned: !!t.pinned, archived: !!t.archived } : null }"""
STORED_TURNS = """async (space) => { const { readThread } = await import('/src/lib/ai-chat/src/chat/threads.ts'); const t = await readThread(space, 'twin'); return t ? t.turns.map((turn) => turn.role === 'you' ? 'you' : 'model:' + turn.parts.map((part) => part.text || '').join('')) : null }"""
BUSY = """async () => (await window.ordenApp.aiChats()).running.length > 0"""
BUSY_WINDOW = """(() => {
  const request = LockManager.prototype.request
  LockManager.prototype.request = function (name, ...rest) {
    const go = () => request.call(this, name, ...rest)
    return String(name).startsWith('orden-ai-answer:') ? new Promise((later) => setTimeout(later, 5000)).then(go) : go()
  }
  const Channel = window.BroadcastChannel
  window.BroadcastChannel = class extends Channel {
    set onmessage(heard) { super.onmessage = heard && ((event) => setTimeout(() => heard.call(this, event), 3000)) }
    get onmessage() { return super.onmessage }
  }
})()"""
HEADS = """async () => (await window.ordenApp.aiChats()).heads.map((one) => one.id)"""
def drive(browser: Browser) -> None:
    a = DRIVE.page(browser, viewport={"width": 1200, "height": 800})
    DRIVE.open(a)
    provider = a.evaluate(SETUP, DRIVE.side(Model))
    a.keyboard.press("Control+Shift+A")
    a.wait_for_function(CHATS)
    space = a.evaluate(SEED, provider)
    b = a.context.new_page()
    b.on("pageerror", lambda error: wrong(f"page error in B: {error}"))
    DRIVE.open(b)
    b.keyboard.press("Control+Shift+A")
    b.wait_for_function(CHATS)
    say(f"A opened {a.evaluate(OPEN)!r}, B opened {b.evaluate(OPEN)!r}")
    a.evaluate("async () => (await window.ordenApp.aiChats()).rename('Herons at night', 'twin')")
    a.wait_for_timeout(600)
    b.evaluate("async () => (await window.ordenApp.aiChats()).pin('twin')")
    b.wait_for_timeout(600)
    kept = a.evaluate(STORED, space)
    say(f"after a rename in A and a pin in B: {kept}")
    if not kept or kept["title"] != "Herons at night" or not kept["pinned"]:
        wrong(f"one window wrote over the other: {kept}")
    asks = "async (words) => (await window.ordenApp.aiChats()).send(words)"
    a.evaluate(asks, "Asked in A")
    b.evaluate(asks, "Asked in B")
    for _ in range(100):
        told = a.evaluate(STORED_TURNS, space)
        if told and told.count("you") == 3 and told[-1] == "model:Herons sleep standing." and not a.evaluate(BUSY) and not b.evaluate(BUSY):
            break
        a.wait_for_timeout(200)
    told = a.evaluate(STORED_TURNS, space)
    say(f"after a send in A and in B at once: {Model.most} answered at a time, stored {told}")
    if Model.most != 1:
        wrong(f"two windows answered the same chat at once ({Model.most} at a time)")
    if not told or told.count("you") != 3:
        wrong(f"a message sent in one window was lost: {told}")
    c = a.context.new_page()
    c.add_init_script(BUSY_WINDOW)
    c.on("pageerror", lambda error: wrong(f"page error in C: {error}"))
    DRIVE.open(c)
    c.keyboard.press("Control+Shift+A")
    c.wait_for_function(CHATS)
    c.evaluate(OPEN)
    Model.pause, Model.most = 4, 0
    a.evaluate(asks, "Asked in A again")
    for _ in range(50):
        if a.evaluate(BUSY):
            break
        a.wait_for_timeout(100)
    c.evaluate(asks, "Asked in a busy window")
    for _ in range(300):
        told = a.evaluate(STORED_TURNS, space)
        if told and told.count("you") == 5 and told[-1] == "model:Herons sleep standing." and not a.evaluate(BUSY) and not c.evaluate(BUSY):
            break
        a.wait_for_timeout(200)
    told = a.evaluate(STORED_TURNS, space)
    say(f"after a send in A and in a window whose locks and messages are late: {Model.most} answered at a time, stored {told}")
    if Model.most != 1:
        wrong(f"a busy window answered a chat another window was answering ({Model.most} at a time)")
    if not told or told.count("you") != 5:
        wrong(f"a message sent in a busy window was lost: {told}")
    c.close()
    Model.pause = 1.5
    a.evaluate("async (space) => { const { deleteThread } = await import('/src/lib/ai-chat/src/chat/threads.ts'); await deleteThread(space, 'twin') }", space)
    a.wait_for_timeout(600)
    b.evaluate("async () => (await window.ordenApp.aiChats()).pin('twin', false)")
    b.wait_for_timeout(600)
    gone = a.evaluate(STORED, space)
    say(f"after a delete in A and an unpin in B: stored {gone}, B lists {b.evaluate(HEADS)}")
    if gone is not None:
        wrong(f"a chat deleted in one window came back from the other: {gone}")
    if "twin" in b.evaluate(HEADS):
        wrong("a chat deleted in one window is still listed in the other")
    a.context.close()
raise SystemExit(DRIVE.run(drive, "two windows on one AI chat keep each other's changes"))
