import json
import sys
import time
from typing import Any
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say, wrong = DRIVE.say, DRIVE.wrong
ORIGIN = harness.worker_origin()
PATIENCE = 60
SIGNED_OUT_WITHIN = 30
QUIET_FOR = 20
MOST_KNOCKS = 3
def main() -> int:
    worker = harness.Worker(DRIVE)
    with DRIVE.session() as browser:
        worker.start()
        token = worker.account("dead@example.com")
        context = browser.new_context(viewport={"width": 1100, "height": 720})
        context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
        page = context.new_page()
        knocks: list[float] = []
        greeted: list[bool] = []
        def socket(made: Any) -> None:
            if "/v2/hub" not in made.url:
                return
            knocks.append(time.monotonic())
            made.on("framesent", lambda sent: greeted.append(True) if '"t":"hello"' in str(sent) else None)
        page.on("websocket", socket)
        page.goto(ORIGIN, wait_until="domcontentloaded")
        DRIVE.wait_for(page, "() => window.ordenApp?.account.signedIn", "the session", PATIENCE)
        until = time.monotonic() + PATIENCE
        while not greeted and time.monotonic() < until:
            page.wait_for_timeout(100)
        if not greeted:
            raise SystemExit("the hub never said hello")
        say(f"the hub is open after {len(knocks)} knock(s)")
        worker.sql("update sessions set expires_at = 1;")
        ended = time.monotonic()
        before = len(knocks)
        page.evaluate("() => window.dispatchEvent(new Event('online'))")
        until = ended + SIGNED_OUT_WITHIN
        while page.evaluate("() => window.ordenApp.account.signedIn") and time.monotonic() < until:
            page.wait_for_timeout(250)
        after = len(knocks) - before
        if page.evaluate("() => window.ordenApp.account.signedIn"):
            wrong(f"{SIGNED_OUT_WITHIN} s after its session ended the window is still signed in, the hub knocked {after} times")
        else:
            say(f"signed out {time.monotonic() - ended:.1f} s after the session ended, the hub knocked {after} time(s)")
        page.wait_for_timeout(QUIET_FOR * 1000)
        late = len(knocks) - before - after
        if late:
            wrong(f"the hub knocked {late} more times in the {QUIET_FOR} s after")
        if after > MOST_KNOCKS:
            wrong(f"the hub knocked {after} times on a dead session, at most {MOST_KNOCKS} were wanted")
        context.close()
    print("\nthe hub stops on a dead session" if not DRIVE.failures else f"\n{len(DRIVE.failures)} thing(s) wrong", flush=True)
    return 1 if DRIVE.failures else 0
sys.exit(main())
