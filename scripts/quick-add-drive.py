from __future__ import annotations
import subprocess
from native_app import Driven, run, waited

def tool(*words: str) -> str:
    return subprocess.run(["xdotool", *words], capture_output=True, text=True, check=False, timeout=10).stdout
def walk(app: Driven, _: object) -> None:
    app.start()
    def shown() -> set[str]:
        return set(tool("search", "--onlyvisible", "--class", app.exe.name).split())
    def left() -> bool:
        tool("key", "Escape")
        return shown() == before
    before = shown()
    for turn in range(1, 5):
        app.spawn("--quick-add").wait(20)
        if not waited(lambda: shown() > before, 20, 0.1):
            raise SystemExit(f"quick add never came up at opening {turn}: {before} {shown()}")
        if not waited(left, 8, 0.5):
            raise SystemExit(f"quick add heard no Escape at opening {turn}; the keyboard is in window {tool('getwindowfocus').strip()}")
        print(f"quick add heard Escape at opening {turn}", flush=True)
if __name__ == "__main__":
    run(walk)
