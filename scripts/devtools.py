from __future__ import annotations
import base64
import json
import os
import socket
import struct
import time
import urllib.request
from urllib.parse import urlparse

def targets(at: int) -> list[dict]:
    with urllib.request.urlopen(f"http://127.0.0.1:{at}/json/list", timeout=10) as answer:
        return json.loads(answer.read())
class _Socket:
    def __init__(self, url: str, seconds: float = 30) -> None:
        parsed = urlparse(url)
        self.sock = socket.create_connection((parsed.hostname, parsed.port or 80), timeout=seconds)
        key = base64.b64encode(os.urandom(16)).decode()
        path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
        self.sock.sendall(
            (
                f"GET {path} HTTP/1.1\r\nHost: {parsed.hostname}:{parsed.port}\r\n"
                "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
            ).encode()
        )
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(1)
            if not chunk:
                raise ConnectionError("the socket closed during the handshake")
            head += chunk
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise ConnectionError(head.decode("latin-1"))
    def _exactly(self, count: int) -> bytes:
        out = bytearray()
        while len(out) < count:
            chunk = self.sock.recv(count - len(out))
            if not chunk:
                raise ConnectionError("the socket closed")
            out += chunk
        return bytes(out)
    def _frame(self, opcode: int, data: bytes) -> None:
        head = bytearray([0x80 | opcode])
        if len(data) < 126:
            head.append(0x80 | len(data))
        elif len(data) < 65536:
            head.append(0x80 | 126)
            head += struct.pack(">H", len(data))
        else:
            head.append(0x80 | 127)
            head += struct.pack(">Q", len(data))
        mask = os.urandom(4)
        self.sock.sendall(bytes(head) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
    def send(self, text: str) -> None:
        self._frame(0x1, text.encode())
    def receive(self) -> str:
        parts = bytearray()
        while True:
            first, second = self._exactly(2)
            opcode = first & 0x0F
            length = second & 0x7F
            if length == 126:
                length = struct.unpack(">H", self._exactly(2))[0]
            elif length == 127:
                length = struct.unpack(">Q", self._exactly(8))[0]
            data = self._exactly(length)
            if opcode == 0x9:
                self._frame(0xA, data)
                continue
            if opcode == 0x8:
                raise ConnectionError("the socket was closed")
            parts += data
            if first & 0x80:
                return parts.decode("utf-8", "replace")
    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass
class Session:
    def __init__(self, target: dict) -> None:
        self._socket = _Socket(target["webSocketDebuggerUrl"])
        self._last = 0
        self.events: list[dict] = []
    def call(self, method: str, params: dict | None = None, seconds: float = 30) -> dict:
        self._last += 1
        mine = self._last
        self._socket.send(json.dumps({"id": mine, "method": method, "params": params or {}}))
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            self._socket.sock.settimeout(max(0.1, until - time.monotonic()))
            said = json.loads(self._socket.receive())
            if said.get("id") == mine:
                return {"error": said["error"]} if "error" in said else said.get("result", {})
            if "method" in said:
                self.events.append(said)
        return {"error": "no answer"}
    def ended(self, method: str, event: str, seconds: float = 10) -> None:
        self._last += 1
        self._socket.send(json.dumps({"id": self._last, "method": method, "params": {}}))
        self._socket.sock.settimeout(seconds)
        while json.loads(self._socket.receive()).get("method") != event:
            pass
    def listen(self, seconds: float) -> None:
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            self._socket.sock.settimeout(max(0.05, until - time.monotonic()))
            try:
                said = json.loads(self._socket.receive())
            except (TimeoutError, socket.timeout):
                return
            if "method" in said:
                self.events.append(said)
    def value(self, expression: str, context: int | None = None, console: bool = False) -> object:
        params: dict[str, object] = {"expression": expression, "returnByValue": True}
        if context is not None:
            params["contextId"] = context
        if console:
            params["includeCommandLineAPI"] = True
        said = self.call("Runtime.evaluate", params)
        return said.get("result", {}).get("value", said)
    def world(self, name: str, frame: str | None = None) -> int | None:
        if frame is None:
            frame = self.call("Page.getFrameTree").get("frameTree", {}).get("frame", {}).get("id")
        made = self.call("Page.createIsolatedWorld", {"frameId": frame, "worldName": name})
        return made.get("executionContextId")
    def close(self) -> None:
        self._socket.close()
WINDOW = ("http://tauri.localhost/", "tauri://localhost/")
def crash(debug: int, *addresses: str) -> None:
    for target in targets(debug):
        if target.get("type") == "page" and (target.get("url") or "").startswith(addresses):
            tools = Session(target)
            try:
                tools.call("Inspector.enable")
                tools.ended("Page.crash", "Inspector.targetCrashed")
            finally:
                tools.close()
            return
    raise SystemExit(f"no page at {addresses} among {[one.get('url') for one in targets(debug)]}")
def thrown(events: list[dict]) -> list[str]:
    out: list[str] = []
    for one in events:
        if one.get("method") != "Runtime.exceptionThrown":
            continue
        details = one.get("params", {}).get("exceptionDetails", {})
        text = details.get("exception", {}).get("description") or details.get("text") or ""
        first = text.splitlines()[0] if text else ""
        out.append(f"{first} @ {details.get('url', '')[:140]}")
    return out
