import base64
import http.server
import json
import struct
import zlib
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
FIELD = ".ask textarea"
def png(width: int, height: int, colour: tuple[int, int, int]) -> str:
    row = b"\x00" + bytes(colour) * width
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
    raw = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    raw += chunk(b"IDAT", zlib.compress(row * height)) + chunk(b"IEND", b"")
    return base64.b64encode(raw).decode()
ANSWERED = png(240, 160, (200, 60, 40))
SENT = png(200, 120, (40, 110, 200))
SETUP = """(base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
}"""
PASTE = """(data) => {
  const bytes = Uint8Array.from(atob(data), (one) => one.charCodeAt(0))
  const file = new File([bytes], 'heron.png', { type: 'image/png' })
  const carried = new DataTransfer()
  carried.items.add(file)
  const field = document.querySelector('.ask textarea')
  field.focus()
  field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true }))
}"""
BIG = """() => {
  const big = document.querySelector('.orden-lightbox img')
  if (!big || !big.complete || !big.naturalWidth) return null
  const box = big.getBoundingClientRect()
  return { src: big.getAttribute('src').slice(0, 30), alt: big.alt, width: Math.round(box.width),
    covers: big.closest('.orden-lightbox').dataset.covers }
}"""
IDLE = "() => !document.querySelector('.ask .go[aria-label=\"Stop\"]')"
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
        raw = json.dumps({"data": [{"id": "fake-small", "name": "Fake Small", "context_length": 32000,
                          "architecture": {"input_modalities": ["text", "image"]}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)
    def _send(self, event: dict) -> None:
        self.wfile.write(f"data: {json.dumps(event)}\n\n".encode())
        self.wfile.flush()
    def do_POST(self) -> None:  # noqa: N802
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        words = f"A red one:\n\n![A red box](data:image/png;base64,{ANSWERED})\n"
        self._send({"model": "fake-small", "choices": [{"delta": {"content": words}}]})
        self._send({"model": "fake-small", "choices": [{"delta": {}, "finish_reason": "stop"}]})
        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()
def opens(page: Page, small: str, what: str, scheme: str, name: str) -> dict:
    target = page.locator(small).first
    target.wait_for()
    cursor = target.evaluate("(one) => getComputedStyle(one).cursor")
    if cursor != "pointer":
        wrong(f"[{scheme}] {what} shows a {cursor} cursor, not a pointing hand")
    target.click()
    said = wait_for(page, f"({BIG})()", f"[{scheme}] {what} open large")
    say(f"[{scheme}] {what}: {json.dumps(said)}")
    if said["covers"] != "all":
        wrong(f"[{scheme}] the lightbox over {what} does not cover web pages")
    DRIVE.shot(page, f"{scheme}-{name}")
    page.keyboard.press("Escape")
    wait_for(page, "!document.querySelector('.orden-lightbox')", f"[{scheme}] the lightbox gone")
    return said  # type: ignore[no-any-return]
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
        DRIVE.open(page)
        DRIVE.seed(page, "# Herons\n\nA heron stands still.\n")
        page.evaluate(SETUP, origin)
        DRIVE.open_note(page, "Herons")
        page.evaluate("() => window.orden.focus()")
        page.keyboard.press("Control+Shift+A")
        page.wait_for_selector(FIELD)
        page.evaluate(PASTE, SENT)
        wait_for(page, "document.querySelector('.ask .chip .thumb img')", f"[{scheme}] the pasted picture's chip")
        chip = opens(page, ".ask .chip .thumb", "the picture about to be sent", scheme, "chip")
        if not chip["src"].startswith("data:image/"):
            wrong(f"[{scheme}] the chip opened {chip['src']}")
        page.locator(FIELD).click()
        page.keyboard.type("What bird is this?", delay=1)
        page.keyboard.press("Enter")
        page.wait_for_function("() => document.querySelector('.words img')", timeout=30000)
        page.wait_for_function(IDLE)
        DRIVE.shot(page, f"{scheme}-chat")
        sent = opens(page, ".went .shot", "the picture sent with a message", scheme, "sent")
        if sent["alt"] != "heron.png":
            wrong(f"[{scheme}] the sent picture opened as {sent['alt']!r}")
        answered = opens(page, ".words img", "the picture in the answer", scheme, "answered")
        if answered["alt"] != "A red box" or answered["width"] < 240:
            wrong(f"[{scheme}] the answer's picture did not open whole: {answered}")
        page.context.close()
raise SystemExit(DRIVE.run(drive, "every picture in an AI chat opens large"))
