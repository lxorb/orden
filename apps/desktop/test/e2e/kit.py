from __future__ import annotations
import base64
import http.server
import json
import struct
import time
import zlib
from collections.abc import Callable, Sequence
from typing import Any
from harness import Drive

ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9{0}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0{1} Safari/537.36"
TOUCH = {"has_touch": True, "is_mobile": True, "device_scale_factor": 2}
DESK = {"viewport": {"width": 1280, "height": 860}}
PHONE = {"viewport": {"width": 390, "height": 844}, "user_agent": ANDROID.format("", " Mobile"), **TOUCH}
TABLET = {"viewport": {"width": 1180, "height": 820}, "user_agent": ANDROID.format(" Tablet", ""), **TOUCH}
KEYBOARD = """(height) => {
  Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => innerHeight - height })
  visualViewport.dispatchEvent(new Event('resize'))
}"""
PUT = """
async ({ path, type, data }) => {
  const open = indexedDB.open('orden')
  const db = await new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  const made = Date.now()
  await new Promise((resolve, reject) => {
    const write = db.transaction(['assets', 'stats', 'meta'], 'readwrite')
    write.objectStore('assets').put({ path, type, data, modified: made })
    write.objectStore('stats').put({ path, modified: made, created: made, turn: crypto.randomUUID() })
    write.objectStore('meta').put(crypto.randomUUID(), 'version')
    write.oncomplete = () => resolve()
    write.onerror = () => reject(write.error)
  })
  db.close()
  await window.ordenApp.workspace.loadTree()
}
"""
PROVIDER = """
(base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
}
"""
def put(page: Any, path: str, data: bytes, kind: str) -> None:
    page.evaluate(PUT, {"path": path, "type": kind, "data": base64.b64encode(data).decode()})
def png(width: int, height: int, tint: tuple[int, int, int] = (90, 140, 200)) -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = b"".join(
        b"\0" + b"".join(bytes((tint[0] * (x + 1) // width, tint[1] * (y + 1) // height, tint[2])) for x in range(width))
        for y in range(height)
    )
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")
def pdf(pages: Sequence[Sequence[str]], width: int = 595, height: int = 842, more: str = "") -> bytes:
    kids = " ".join(f"{4 + 2 * at} 0 R" for at in range(len(pages)))
    parts = [
        f"<</Type/Catalog/Pages 2 0 R{more}>>",
        f"<</Type/Pages/Kids[{kids}]/Count {len(pages)}>>",
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    for at, lines in enumerate(pages):
        drawn = "\n".join(f"BT /F1 12 Tf 40 {height - 60 - row * 16} Td ({line}) Tj ET" for row, line in enumerate(lines))
        parts.append(
            f"<</Type/Page/Parent 2 0 R/MediaBox[0 0 {width} {height}]"
            f"/Resources<</Font<</F1 3 0 R>>>>/Contents {5 + 2 * at} 0 R>>"
        )
        parts.append(f"<</Length {len(drawn)}>>stream\n{drawn}\nendstream")
    out, places = "%PDF-1.4\n", []
    for number, part in enumerate(parts, 1):
        places.append(len(out))
        out += f"{number} 0 obj{part}endobj\n"
    rows = "".join(f"{place:010d} 00000 n \n" for place in places)
    size = len(parts) + 1
    return f"{out}xref\n0 {size}\n0000000000 65535 f \n{rows}trailer<</Root 1 0 R/Size {size}>>\nstartxref\n{len(out)}\n%%EOF\n".encode("latin-1")
class Model:
    def __init__(self, drive: Drive, *words: str) -> None:
        self.words = list(words) or ["Herons ", "stand ", "still."]
        self.pause = 0.0
        self.refuse = ""
        self.seen: list[dict[str, Any]] = []
        self.answer: Callable[[dict[str, Any]], Sequence[dict[str, Any]]] = lambda _asked: [{"content": one} for one in self.words]
        model = self
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return
            def head(self, code: int, kind: str = "application/json", body: bytes = b"") -> None:
                self.send_response(code)
                self.send_header("Content-Type", kind)
                for name in ("Origin", "Headers", "Methods"):
                    self.send_header(f"Access-Control-Allow-{name}", "*")
                if kind == "application/json":
                    self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def do_OPTIONS(self) -> None:  # noqa: N802
                self.head(204)
            def do_GET(self) -> None:  # noqa: N802
                rows = [{"id": "fake-small", "context_length": 32000}, {"id": "fake-large", "context_length": 200000}]
                self.head(200, body=json.dumps({"object": "list", "data": rows}).encode())
            def do_POST(self) -> None:  # noqa: N802
                asked = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
                model.seen.append(asked)
                if model.refuse:
                    self.head(401, body=json.dumps({"error": {"message": model.refuse}}).encode())
                    return
                deltas = list(model.answer(asked))
                ended = "tool_calls" if any("tool_calls" in one for one in deltas) else "stop"
                events = [{"choices": [{"delta": one}]} for one in deltas]
                events.append({"choices": [{"delta": {}, "finish_reason": ended}], "usage": {"prompt_tokens": 4000, "completion_tokens": 3000}})
                self.close_connection = True
                self.head(200, "text/event-stream")
                try:
                    for one in events:
                        self.wfile.write(f"data: {json.dumps({'model': asked.get('model'), **one})}\n\n".encode())
                        self.wfile.flush()
                        time.sleep(model.pause)
                    self.wfile.write(b"data: [DONE]\n\n")
                except OSError:
                    return
        self.origin = drive.side(Handler)
    def ready(self, page: Any) -> None:
        page.wait_for_function("() => !!window.ordenApp?.ai")
        page.evaluate(PROVIDER, self.origin)
    def heard(self) -> str:
        return json.dumps(self.seen[-1].get("messages", [])) if self.seen else ""
