import http.server
import json
import threading
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive
DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
FIELD = ".ask textarea"
SILENCE = 2500
GO = threading.Semaphore(0)
CUT = threading.Event()
WORDS = {"content": "A short update: I read the note and now look for the rest."}
CALL = {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "read_note", "arguments": '{"path":"Herons.md"}'}}]}
END = "Herons wait."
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
    def _say(self, delta: dict[str, Any], finish: str | None = None) -> None:
        choice = {"delta": delta, **({"finish_reason": finish} if finish else {})}
        self.wfile.write(f"data: {json.dumps({'model': 'fake-small', 'choices': [choice]})}\n\n".encode())
        self.wfile.flush()
    def do_POST(self) -> None:  # noqa: N802
        asked = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        self.wfile.flush()
        second = asked["messages"][-1]["role"] == "tool"
        try:
            GO.acquire(timeout=60)
            self._say({"content": END} if second else WORDS)
            GO.acquire(timeout=60)
            if CUT.is_set():
                return
            self._say({} if second else CALL, "stop" if second else "tool_calls")
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        except OSError:
            return
SETUP = """(base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
}"""
FACE = "document.querySelectorAll('.ask .talk [data-motion=\"shimmer\"]').length"
MOVES = """() => {
  const face = document.querySelector('.ask .talk [data-motion="shimmer"]')
  const box = face?.getBoundingClientRect()
  const talk = document.querySelector('.ask .talk').getBoundingClientRect()
  return !!face && box.bottom <= talk.bottom + 1 && face.getAnimations().some((one) => one.playState === 'running')
}"""
ASKS = """(state) => {
  const thread = window.__chat.thread
  const turn = thread.turns.at(-1)
  const part = { kind: 'tool', id: 'q', verb: 'question', args: {}, state,
    ...(state === 'asking' ? { result: { text: '', images: [], error: false, approval: 'que_1', questions: [
      { question: 'Which lake?', header: 'Lake', options: [{ label: 'The near one', description: '' }] }] } } : {}) }
  const held = turn.parts.findIndex((one) => one.id === 'q')
  const index = held < 0 ? turn.parts.length : held
  turn.parts[index] = part
  window.__chat.heard(thread, { type: 'part', turn: turn.id, index, part })
}"""
def shot(page: Page, name: str) -> None:
    DRIVE.shot(page, name, clip=page.locator(".ask").bounding_box())
def works(page: Page, name: str) -> None:
    for _ in range(3):
        page.wait_for_timeout(SILENCE / 3)
        if not page.evaluate(MOVES):
            wrong(f"{name}: nothing shows the answer is under way")
            break
    shot(page, name)
def rests(page: Page, name: str) -> None:
    page.wait_for_timeout(400)
    if page.evaluate(FACE):
        wrong(f"{name}: the chat still shows an answer under way")
    shot(page, name)
def ask(page: Page, words: str) -> None:
    page.locator(FIELD).fill(words)
    page.keyboard.press("Enter")
    wait_for(page, "window.__chat.running.length > 0", "the answer to start")
def shows(page: Page, words: str) -> None:
    wait_for(page, f"document.querySelector('.ask .talk').textContent.includes({json.dumps(words)})", words)
ENDED = "window.__chat.running.length === 0"
def look(browser: Browser, origin: str, scheme: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
    DRIVE.open(page)
    DRIVE.seed(page, "# Herons\n\nA heron stands still.\n")
    page.evaluate(SETUP, origin)
    DRIVE.open_note(page, "Herons")
    page.evaluate("() => window.orden.focus()")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
    page.evaluate("async () => { window.__chat = await window.ordenApp.aiChats() }")
    page.wait_for_timeout(500)
    say(f"{scheme}: an answer shows it is under way in every silence, and not while it asks")
    ask(page, "Tell me about herons")
    works(page, f"{scheme}-1-before-the-first-word")
    GO.release()
    shows(page, "A short update")
    works(page, f"{scheme}-2-silent-after-words")
    page.evaluate(ASKS, "asking")
    rests(page, f"{scheme}-3-asks-you")
    page.evaluate(ASKS, "running")
    works(page, f"{scheme}-4-tool-runs")
    GO.release()
    wait_for(page, "window.__chat.turns.at(-1).parts.some((one) => one.id === 'c1' && one.state !== 'running')", "the tool")
    works(page, f"{scheme}-5-after-a-tool")
    GO.release()
    shows(page, END)
    works(page, f"{scheme}-6-silent-before-the-end")
    GO.release()
    wait_for(page, ENDED, "the answer to end")
    rests(page, f"{scheme}-7-ended")
    say(f"{scheme}: Stop and a lost connection end it")
    ask(page, "And once more")
    GO.release()
    wait_for(page, "window.__chat.turns.at(-1).parts.length > 0", "the words")
    page.locator('.ask .go[aria-label="Stop"]').click()
    wait_for(page, ENDED, "the answer to stop")
    rests(page, f"{scheme}-8-stopped")
    GO.release()
    page.wait_for_timeout(300)
    for command in ("/compact", "/subtask look at it again"):
        said = page.locator(".ask .talk").inner_text().count("Stopped")
        page.locator(FIELD).fill(command)
        page.keyboard.press("Enter")
        wait_for(page, "window.__chat.running.length > 0", f"{command} to start")
        works(page, f"{scheme}-8-{command[1:8]}")
        page.locator('.ask .go[aria-label="Stop"]').click()
        wait_for(page, ENDED, f"{command} to stop", 2)
        page.wait_for_timeout(300)
        if page.locator(".ask .talk").inner_text().count("Stopped") != said + 1:
            wrong(f"{scheme}: the chat does not say {command} was stopped")
        rests(page, f"{scheme}-8-{command[1:8]}-stopped")
        GO.release(2)
        page.wait_for_timeout(300)
        while GO.acquire(blocking=False):
            pass
    CUT.set()
    ask(page, "A last time")
    GO.release()
    wait_for(page, "window.__chat.turns.at(-1).parts.length > 0", "the words")
    GO.release()
    wait_for(page, ENDED, "the answer to fail")
    rests(page, f"{scheme}-9-connection-lost")
    CUT.clear()
    page.context.close()
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    for scheme in ("light", "dark"):
        look(browser, origin, scheme)
raise SystemExit(DRIVE.run(drive, "an AI answer shows it is under way until it ends, stops or fails"))
