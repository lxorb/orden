import json
import os
import time
import urllib.request
import native_app
from pathlib import Path

CONFIG = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / os.environ.get("DRIVEN_ID", "so.orden.Orden")
APP = native_app.endpoint(CONFIG, seconds=60, tell=False)
def said(code, timeout=10, tries=6):
    body = json.dumps({"verb": "eval", "args": {"code": code, "yes": True}, "rest": []})
    asked = urllib.request.Request(
        f"http://127.0.0.1:{APP.port}/",
        data=body.encode(),
        headers={"authorization": f"Bearer {APP.secret}", "content-type": "application/json"},
        method="POST",
    )
    for at in range(tries):
        if at:
            time.sleep(1)
        try:
            with urllib.request.urlopen(asked, timeout=timeout) as answer:
                return json.loads(answer.read())
        except (TimeoutError, OSError):
            pass
    return None
def run(code, timeout=10):
    answer = said(code, timeout)
    return answer.get("value") if answer and answer.get("ok") else None
def until(code, seconds=20):
    for _ in range(seconds * 4):
        said = run(code)
        if said:
            return said
        time.sleep(0.25)
    return None
