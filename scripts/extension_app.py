from __future__ import annotations
import json
import os
import pathlib
import secrets
import subprocess
import tempfile
import time
from typing import Any
from devtools import targets
from fresh_app import ended
from native_app import App, config_of, endpoint, forward, free_port

class Stop(Exception):
    pass
class ExtensionApp:
    def __init__(self, exe: pathlib.Path, identifier: str, out: pathlib.Path, **more: str) -> None:
        self.exe, self.out, self.more = exe, out, more
        self.config = config_of(identifier)
        self.secret = secrets.token_hex(32)
        self.debug = free_port()
        self.spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-extension-spaces-"))
        self.process: subprocess.Popen[bytes] | None = None
        self.app: App | None = None
        self.shots = 0
        self.after = "it started"
    def step(self, what: str) -> None:
        self.after = what
        print(f"step: {what}", flush=True)
    def fail(self, what: str) -> None:
        raise Stop(what)
    def alive(self) -> None:
        code = self.process.poll() if self.process else None
        if code is not None:
            self.process = None
            raise Stop(f"the app died after {self.after} (exit code {code}, {code & 0xFFFFFFFF:#x})")
    def shot(self, name: str) -> None:
        self.shots += 1
        path = self.out / f"{self.shots:02d}-{name}.png"
        try:
            import mss
            import mss.tools
            with mss.mss() as screen:
                grabbed = screen.grab(screen.monitors[0])
                mss.tools.to_png(grabbed.rgb, grabbed.size, output=str(path))
            print(f"screenshot: {path.name}", flush=True)
        except Exception as error:  # noqa: BLE001 - a screenshot never decides the drive
            print(f"::warning::no screenshot {path.name}: {error}", flush=True)
    def start(self) -> None:
        (self.config / "automation.json").write_text(json.dumps({"port": 0, "secret": self.secret, "eval": True}), encoding="utf-8")
        env = {**os.environ, "ORDEN_SPACES_DIR": str(self.spaces), "ORDEN_CEF_DEBUG_PORT": str(self.debug), **self.more}
        self.process = subprocess.Popen([str(self.exe)], env=env, cwd=str(self.exe.parent))
        self.app = endpoint(self.config, self.process.pid, self.secret)
        self.waited("!!orden.workspace", 90, "the app never showed its workspace")
        forward(self.app, self.process.pid)
        time.sleep(2)
    def stopped(self) -> None:
        if self.process:
            ended(self.process, gentle=True)
            self.process = None
    def eval(self, code: str, seconds: float | None = None) -> Any:
        self.alive()
        assert self.app is not None
        return self.app.eval(code, seconds)
    def waited(self, code: str, seconds: float, why: str) -> Any:
        until = time.monotonic() + seconds
        last: Any = None
        while time.monotonic() < until:
            last = self.eval(code)
            if last not in (None, False, "", []) and not (isinstance(last, dict) and "error" in last):
                return last
            time.sleep(0.5)
        self.fail(f"{why}: {last!r}")
    def every(self) -> list[dict[str, Any]]:
        self.alive()
        try:
            return list(targets(self.debug))
        except (OSError, ValueError):
            return []
