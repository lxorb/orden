import http.server
import json
import time
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive
DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
FIELD = ".ask textarea"
SENTENCE = "A grey heron stands still in the shallow water of the lake and waits for a fish to come near its long legs. "
STREAMED = "\n\n".join(SENTENCE * 3 for _ in range(6))
WORDS = [word + " " for word in STREAMED.replace("\n\n", " \n\n").split(" ") if word]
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
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        try:
            for word in WORDS:
                event = {"model": "fake-small", "choices": [{"delta": {"content": word}}]}
                self.wfile.write(f"data: {json.dumps(event)}\n\n".encode())
                self.wfile.flush()
                time.sleep(0.03)
            done = {"model": "fake-small", "choices": [{"delta": {}, "finish_reason": "stop"}]}
            self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode())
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
RECORD = """() => {
  const box = document.querySelector('.ask .talk')
  const frames = []
  let on = true
  const tick = () => {
    const live = box.querySelector('.words.live')
    const spans = live ? [...live.querySelectorAll('.fresh-words')] : []
    const seen = spans.map((one) => Number(getComputedStyle(one).opacity))
    frames.push({
      live: !!live,
      spans: spans.length,
      between: seen.filter((one) => one > 0.02 && one < 0.98).length,
      faintest: seen.length ? Math.min(...seen) : 1,
      top: box.scrollTop,
      gap: box.scrollHeight - box.scrollTop - box.clientHeight,
      height: live ? live.getBoundingClientRect().height : 0,
      chars: live ? live.textContent.length : 0,
    })
    if (on) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.__stopRecording = () => {
    on = false
    return frames
  }
}"""
RUNNING = "window.__chat.running.length > 0"
IDLE = "window.__chat.running.length === 0"
LEFT = "document.querySelectorAll('.ask .talk .fresh-words').length"
def ask(page: Page, question: str, shots: str | None) -> list[dict[str, Any]]:
    field = page.locator(FIELD)
    field.click()
    field.fill(question)
    page.evaluate(RECORD)
    page.keyboard.press("Enter")
    wait_for(page, RUNNING, "the answer to start")
    if shots:
        for at in range(3):
            page.wait_for_timeout(1200)
            DRIVE.shot(page, f"{shots}-{at + 1}", clip=page.locator(".ask").bounding_box())
    wait_for(page, IDLE, "the answer to end", 120)
    page.wait_for_timeout(800)
    return page.evaluate("window.__stopRecording()")
def steady(frames: list[dict[str, Any]], what: str) -> int:
    live = [one for one in frames if one["live"]]
    if len(live) < 30:
        wrong(f"{what}: only {len(live)} frames of the answer being written were seen")
        return 0
    back = [(a["top"], b["top"]) for a, b in zip(live, live[1:]) if b["top"] < a["top"] - 1]
    if back:
        wrong(f"{what}: the chat scrolled back while the answer was written: {back[:5]}")
    shrunk = [(a["height"], b["height"]) for a, b in zip(live, live[1:]) if b["height"] < a["height"] - 1]
    if shrunk:
        wrong(f"{what}: the answer got shorter while it was written: {shrunk[:5]}")
    lost = [(a["chars"], b["chars"]) for a, b in zip(live, live[1:]) if b["chars"] < a["chars"]]
    if lost:
        wrong(f"{what}: words went missing while the answer was written: {lost[:5]}")
    far = max(one["gap"] for one in live[len(live) // 2 :])
    say(f"{what}: {len(live)} frames, the furthest the end of the answer was below the chat's bottom {far} px")
    return far
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme="light")
    DRIVE.open(page)
    DRIVE.seed(page, "# Herons\n\nA heron stands still.\n")
    page.evaluate(SETUP, origin)
    DRIVE.open_note(page, "Herons")
    page.evaluate("() => window.orden.focus()")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
    page.evaluate("async () => { window.__chat = await window.ordenApp.aiChats() }")
    page.wait_for_timeout(500)
    say("new words fade in while the answer is written, and the chat scrolls on steadily")
    frames = ask(page, "Tell me about herons", "fading")
    fading = [one for one in frames if one["between"]]
    say(f"{len(fading)} of {len(frames)} frames held words partway faded in, the faintest at {min(one['faintest'] for one in frames)}")
    if len(fading) < 10:
        wrong(f"only {len(fading)} frames showed words fading in")
    if page.evaluate(LEFT):
        wrong("words of the written answer are still wrapped for fading")
    fading_far = steady(frames, "fading")
    if page.evaluate("document.querySelector('.ask .talk').textContent.includes('fish to come near its long legs.')") is not True:
        wrong("the answer was not shown whole")
    DRIVE.shot(page, "after", clip=page.locator(".ask").bounding_box())
    say("with less motion asked for, the words appear without fading")
    page.emulate_media(reduced_motion="reduce")
    page.reload()
    DRIVE.ready(page)
    page.evaluate("() => window.orden?.focus()")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
    page.evaluate("async () => { window.__chat = await window.ordenApp.aiChats() }")
    page.wait_for_timeout(500)
    still = ask(page, "And once more, still", None)
    if any(one["spans"] for one in still):
        wrong("words faded in although less motion was asked for")
    still_far = steady(still, "still")
    if fading_far > still_far + 40:
        wrong(f"the end of the answer fell {fading_far} px below the chat while fading, {still_far} px without")
    page.context.close()
raise SystemExit(DRIVE.run(drive, "streamed answer words fade in without slowing, jumping or breaking"))
