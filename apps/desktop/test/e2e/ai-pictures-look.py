import base64
import http.server
import json
import struct
import time
import zlib
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
FIELD = ".ask textarea"
IDLE = "window.__chat.running.length === 0"
def png(width: int, height: int, colour: tuple[int, int, int]) -> str:
    row = b"\x00" + bytes(colour) * width
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
    raw = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    raw += chunk(b"IDAT", zlib.compress(row * height)) + chunk(b"IEND", b"")
    return base64.b64encode(raw).decode()
DRAWN = """(width, height, type = 'image/png', clear = false) => new Promise((done) => {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, { width, height })
  const pen = canvas.getContext('2d')
  const sky = pen.createLinearGradient(0, 0, width, height)
  sky.addColorStop(0, '#1d4e89')
  sky.addColorStop(1, '#f79256')
  pen.fillStyle = sky
  if (!clear) pen.fillRect(0, 0, width, height)
  pen.beginPath()
  pen.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, 7)
  pen.fillStyle = '#00b2ca'
  pen.fill()
  canvas.toBlob(done, type)
})"""
READY = """async ([base, drawn]) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
  window.__chat = await window.ordenApp.aiChats()
  window.__drawn = eval(drawn)
  const { crateTools } = await import('/src/lib/ai-chat/src/chat/tools.ts')
  crateTools.list = async () => ({
    instructions: '',
    tools: [{ name: 'screenshot', description: 'screenshot', inputSchema: { type: 'object' } }],
  })
  const bytes = async (blob) => {
    let text = ''
    for (const one of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(one)
    return btoa(text)
  }
  const shot = { mime: 'image/png', data: await bytes(await window.__drawn(1600, 900)) }
  crateTools.call = async () => ({ text: 'Two pictures', images: [shot, { mime: 'image/png', data: 'bm8=' }], error: false })
}"""
PASTE = """async (pictures) => {
  const carried = new DataTransfer()
  for (const [name, width, height, type, clear, raw] of pictures) {
    const body = raw ? Uint8Array.from(atob(raw), (one) => one.charCodeAt(0)) : await window.__drawn(width, height, type, clear)
    carried.items.add(new File([body], name, { type }))
  }
  const field = document.querySelector('.ask textarea')
  field.focus()
  field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: carried, bubbles: true, cancelable: true }))
}"""
WATCH = """() => {
  window.__frames = []
  window.__watching = true
  const look = () => {
    const talk = document.querySelector('.ask .talk')
    const said = [...document.querySelectorAll('.ask .said')].at(-1)
    if (said) {
      const pictures = [...said.querySelectorAll('img')].map((one) => one.getBoundingClientRect())
      window.__frames.push({
        pending: said.classList.contains('is-pending'),
        high: said.offsetHeight,
        pictures: pictures.map((one) => [Math.round(one.width), Math.round(one.height)]),
        below: talk.scrollHeight - talk.scrollTop - talk.clientHeight,
      })
    }
    if (window.__watching) requestAnimationFrame(() => setTimeout(look))
  }
  look()
}"""
LAID = """() => {
  window.__watching = false
  const said = [...document.querySelectorAll('.ask .said')].at(-1)
  const talk = document.querySelector('.ask .talk').getBoundingClientRect()
  const box = (one) => {
    const { width, height, left, right } = one.getBoundingClientRect()
    return { wide: Math.round(width), high: Math.round(height), left: Math.round(left - talk.left), end: Math.round(talk.right - right) }
  }
  return {
    talk: Math.round(talk.width),
    pictures: [...said.querySelectorAll('.shot')].map(box),
    labels: [...said.querySelectorAll('.went span')].map((one) => one.textContent),
    bubbles: [...said.querySelectorAll('.bubble')].map((one) => one.textContent),
    frames: window.__frames
      .slice(Math.max(0, window.__frames.findIndex((one) => one.pending)))
      .filter((one, at, all) => JSON.stringify(one) !== JSON.stringify(all[at - 1])),
  }
}"""
TOOLS = """() => {
  const said = [...document.querySelectorAll('.ask .said')].at(-1)
  const [first, last] = [...said.querySelectorAll('.tool')].map((one) => one.getBoundingClientRect())
  return {
    beside: said.querySelector('.shot').getBoundingClientRect().left - last.right,
    inside: first.left - said.getBoundingClientRect().left,
  }
}"""
SVG = "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2MDAiIGhlaWdodD0iMzAwIj48Y2lyY2xlIGN4PSIzMDAiIGN5PSIxNTAiIHI9IjEyMCIgZmlsbD0iI2Y3OTI1NiIvPjwvc3ZnPg=="
TALL = png(600, 1800, (247, 146, 86))
GIF = "R0lGODlhAQABAIAAAP8AAP///ywAAAAAAQABAAACAkQBADs="
PICTURES: dict[str, list[list[Any]]] = {
    "wide": [["image.png", 1920, 1050, "image/png"]],
    "tall": [["phone.jpg", 1080, 2340, "image/jpeg"]],
    "long": [["page.png", 300, 2400, "image/png"]],
    "strip": [["strip.png", 2400, 60, "image/png"]],
    "tiny": [["dot.png", 7, 4, "image/png"]],
    "clear": [["logo.png", 800, 400, "image/png", True]],
    "gif": [["dot.gif", 0, 0, "image/gif", False, GIF]],
    "two": [["one.png", 1600, 900, "image/png"], ["two.png", 900, 1600, "image/png"]],
    "five": [[f"{at}.png", 800 + at * 200, 1000, "image/png"] for at in range(5)],
}
REFUSED = {
    "svg": [["drawing.svg", 0, 0, "image/svg+xml", False, SVG]],
    "heic": [["photo.heic", 0, 0, "image/heic", False, "AAAAGGZ0eXBoZWlj"]],
}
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
        raw = json.dumps({"data": [{"id": "fake-small", "name": "Fake Small", "context_length": 1000000,
                          "architecture": {"input_modalities": ["text", "image"]}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)
    def do_POST(self) -> None:  # noqa: N802
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        sent = json.loads(raw)["messages"]
        asked = json.dumps([one["content"] for one in sent if one["role"] == "user"][-1])
        answer = f"![A tall one](data:image/png;base64,{TALL})" if "Please draw" in asked else "A round lake at dusk."
        delta: dict[str, Any] = {"content": answer}
        if "Take your time" in asked:
            time.sleep(4)
        if sent[-1]["role"] != "tool" and "Please look" in asked:
            delta = {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "screenshot", "arguments": "{}"}}]}
        choice = {"delta": delta, "finish_reason": "tool_calls" if "tool_calls" in delta else "stop"}
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        self.wfile.write(f"data: {json.dumps({'model': 'fake-small', 'choices': [choice]})}\n\ndata: [DONE]\n\n".encode())
def send(page: Page, pictures: list[list[Any]], words: str = "") -> dict[str, Any]:
    page.evaluate(PASTE, pictures)
    wait_for(page, f"window.__chat.chips.length === {len(pictures)}", "the pictures about to be sent")
    page.locator(FIELD).fill(words)
    page.evaluate(WATCH)
    page.locator(FIELD).press("Enter")
    page.wait_for_function("() => window.__chat.chips.length === 0")
    wait_for(page, IDLE, "the answer to end")
    page.wait_for_timeout(500)
    return page.evaluate(LAID)  # type: ignore[no-any-return]
def shot(page: Page, name: str) -> None:
    DRIVE.shot(page, name, clip=page.locator(".ask:visible").first.bounding_box())
def fresh(page: Page, where: str) -> None:
    if where == "side":
        page.evaluate("() => window.__chat.newThread()")
def judge(name: str, sent: int, laid: dict[str, Any], words: str = "") -> None:
    pictures = laid["pictures"]
    if laid["bubbles"] != ([words] if words else []):
        wrong(f"{name}: the bubbles say {laid['bubbles']}")
    if len(pictures) != sent or laid["labels"]:
        wrong(f"{name}: {len(pictures)} of {sent} pictures, with the names {laid['labels']}")
    if any(min(one["wide"], one["high"]) < 50 or one["wide"] > 480 or one["high"] > 402 for one in pictures):
        wrong(f"{name}: a picture is too small or too large: {pictures}")
    if len({one["high"] for one in laid["frames"]}) != 1 or not laid["frames"][0]["pending"]:
        wrong(f"{name}: the message changed its height after it was sent: {laid['frames']}")
    if any(one["below"] > 1 for one in laid["frames"]):
        wrong(f"{name}: the chat left its end: {laid['frames']}")
def look(browser: Browser, origin: str, scheme: str, where: str) -> None:
    page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
    DRIVE.open(page)
    page.wait_for_function("typeof window.ordenApp?.aiChats === 'function'")
    page.evaluate(READY, [origin, DRAWN])
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
    if where == "tab":
        send(page, PICTURES["wide"])
        page.locator(".ask .title").click()
        page.locator(".menu [role=menuitem]").filter(has_text="Open in new tab").first.click()
        page.wait_for_selector(".ask.wide textarea")
    name = f"{scheme}-{where}"
    for kind, pictures in PICTURES.items():
        fresh(page, where)
        laid = send(page, pictures)
        judge(f"{name} {kind}", len(pictures), laid)
        say(f"{name} {kind}: {json.dumps(laid['pictures'])}")
        if kind == "wide":
            widest = 480 if where == "tab" else laid["talk"] - 32 - 48
            if abs(laid["pictures"][0]["wide"] - widest) > 1 or laid["pictures"][0]["left"] < laid["pictures"][0]["end"]:
                wrong(f"{name}: one wide picture is not {widest} wide at the end of the chat: {laid['pictures']}")
            page.locator(".said").last.hover()
            page.wait_for_timeout(300)
            room = page.evaluate(TOOLS)
            if not 0 <= room["beside"] <= 4 or room["inside"] < 0:
                wrong(f"{name}: the buttons beside a picture are cut off or far from it: {room}")
        shot(page, f"{name}-{kind}")
    fresh(page, where)
    words = "What does it show? Please look"
    judge(f"{name} words", 1, send(page, PICTURES["wide"], words), words)
    page.evaluate("() => { window.__chat.unfolded = true }")
    page.wait_for_selector(".row .shots .shot img")
    page.wait_for_timeout(500)
    if page.locator(".row .shots .went span").all_inner_texts() != ["Picture"]:
        wrong(f"{name}: a tool's picture that cannot be drawn does not show its name")
    shot(page, f"{name}-tool")
    page.evaluate("() => { window.__chat.unfolded = false }")
    fresh(page, where)
    page.locator(FIELD).fill("Please draw")
    page.locator(FIELD).press("Enter")
    page.wait_for_selector(".words img")
    wait_for(page, IDLE, "the drawn answer")
    page.wait_for_timeout(300)
    drawn = page.locator(".words img").bounding_box()
    if not drawn or round(drawn["height"]) != 400 or abs(drawn["width"] - 400 / 3) > 1:
        wrong(f"{name}: a tall picture in an answer is drawn as {drawn}")
    shot(page, f"{name}-answer")
    page.locator(FIELD).fill("Take your time")
    page.locator(FIELD).press("Enter")
    wait_for(page, "window.__chat.busy", "a running answer")
    page.evaluate(PASTE, PICTURES["wide"])
    wait_for(page, "window.__chat.chips.length === 1", "the picture about to be queued")
    page.locator(FIELD).press("Enter")
    page.wait_for_selector(".queued .shot img")
    page.wait_for_timeout(300)
    if page.locator(".queued .bubble").count():
        wrong(f"{name}: a queued picture without words has an empty bubble")
    shot(page, f"{name}-queued")
    wait_for(page, f"{IDLE} && !window.__chat.queue.length", "the queue to end")
    for kind, pictures in REFUSED.items():
        page.evaluate(PASTE, pictures)
        wait_for(page, f"window.__chat.trouble === '{pictures[0][0]} could not be read.'", f"{kind} refused")
    page.context.close()
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    for scheme in ("light", "dark"):
        for where in ("side", "tab"):
            look(browser, origin, scheme, where)
raise SystemExit(DRIVE.run(drive, "a picture in an AI chat is shown large, alone and without a jump"))
