from __future__ import annotations
import argparse
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
from fresh_app import emptied, ended, fresh, reports_of
from native_app import config_of, endpoint, quit_as_a_person
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    config = config_of(args.identifier)
    fresh(config)
    folder = reports_of(args.identifier)
    emptied(folder)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-spaces-"))
    process: subprocess.Popen[bytes] | None = None
    wrong: list[str] = []
    try:
        secret = secrets.token_hex(32)
        (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)})
        app = endpoint(config, process.pid, secret, 8)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Quitting'); return true", 60)
        root = app.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
        if not isinstance(root, str):
            wrong.append(f"no space was made before quitting: {root}")
        if not (folder / "running.json").is_file():
            wrong.append(f"the running app has no running.json in {folder}, so its going cannot be seen")
        if why := quit_as_a_person(process):
            wrong.append(why)
        elif left := sorted(one.name for one in folder.iterdir()):
            wrong.append(f"the app ended but left {left} in its crash report folder, as if it had not quit well")
    finally:
        if process is not None and process.poll() is None:
            ended(process)
        shutil.rmtree(spaces, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    if not wrong:
        print("the app quit as a person quits it, ended with 0 and left no marker and no report", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
