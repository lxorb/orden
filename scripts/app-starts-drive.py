from __future__ import annotations
import argparse
import pathlib
from fresh_app import ended
from native_app import Driven, left_ended, run

TAIL = 80
UNPACKED = "--appimage-extract-and-run"
def tail(log: pathlib.Path) -> str:
    return "\n".join(log.read_bytes().decode("utf-8", "replace").splitlines()[-TAIL:]) or "(no output)"
def walk(app: Driven, args: argparse.Namespace) -> None:
    log = app.folder("app-starts") / "app.log"
    app.output = log.open("wb")
    app.arm()
    process = app.spawn(*[UNPACKED] * args.unpacked)
    try:
        app.reach(process.pid, key=False)
    except SystemExit as why:
        app.wrong.append(str(why))
    ended(process)
    left_ended(process.pid)
    if app.wrong:
        print(f"::group::the app, its last {TAIL} lines\n{tail(log)}\n::endgroup::", flush=True)
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument(UNPACKED, dest="unpacked", action="store_true"), real=lambda _: True)
