from __future__ import annotations
import time
from typing import Any
import mss
import mss.tools
from native_app import Driven, Hand, run, to_screen

PAGE = b"""<!doctype html><title>a</title><body style='margin:0;height:100vh;background:#00c800'><script>
const say = (kind) => fetch('/said', { method: 'POST', body: JSON.stringify({ kind, size: [innerWidth, innerHeight] }) })
addEventListener('click', async () => {
  if (document.fullscreenElement) return
  if (location.search) navigator.keyboard.lock(['Escape']).then(() => say('keeps Escape'), (e) => say('no lock ' + e))
  await document.documentElement.requestFullscreen()
}, true)
addEventListener('keydown', (e) => say('key ' + e.key), true)
document.addEventListener('fullscreenchange', () => say(document.fullscreenElement ? 'fills' : 'shrinks'))
say('ready')
</script>"""


def picture(name: str) -> None:
    with mss.mss() as screen:
        took = screen.grab(screen.monitors[1])
        mss.tools.to_png(took.rgb, took.size, output=f"embed-out/hint-{name}.png")


def walk(app: Driven, _: Any) -> None:
    site = app.site(lambda asked: (200, {}, PAGE))
    app.start()
    hand = Hand()
    for name in ("plain", "lock"):
        since = len(site.said)
        app.opened(site.url + ("?lock" if name == "lock" else ""))
        site.heard("ready", since, 40)
        time.sleep(2)
        app.front()
        size = app.eval("return [innerWidth, innerHeight]")
        hand.click(*to_screen(app)(size[0] * 0.65, size[1] * 0.6))
        site.heard("fills", since, 10)
        time.sleep(1.5)
        picture(f"{name}-first")
        time.sleep(7)
        picture(f"{name}-later")
        hand.move(size[0] / 2, 0)
        time.sleep(1.5)
        picture(f"{name}-edge")
        hand.move(size[0] / 2, size[1] / 2)
        hand.tap("Escape")
        time.sleep(1.5)
        print("TAPPED", name, site.said[since:], flush=True)
        if not any(one["kind"] == "shrinks" for one in site.said[since:]):
            hand.key("Escape", True)
            time.sleep(3)
            hand.key("Escape", False)
            time.sleep(1)
            print("HELD", name, site.said[since:], flush=True)


if __name__ == "__main__":
    run(walk)
