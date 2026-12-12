from __future__ import annotations
import argparse
import importlib
import json
import os
import pathlib
import secrets
import shutil
import subprocess
import sys
import tempfile
from fresh_app import ended, fresh
from native_app import config_of, endpoint, quit_as_a_person
said = importlib.import_module("said-invariants")
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    config = config_of(args.identifier)
    fresh(config)
    folder = said.logs_of(args.identifier) / "crash-reports"
    aside = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-reports-"))
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-quit-spaces-"))
    process: subprocess.Popen[bytes] | None = None
    wrong: list[str] = []
    try:
        if folder.is_dir():
            shutil.copytree(folder, aside, dirs_exist_ok=True)
            shutil.rmtree(folder)
        secret = secrets.token_hex(32)
        (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
        process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)})
        app = endpoint(config, process.pid, secret, 8)
        app.eval("if (!orden.workspace.spaces.length) await orden.workspace.addSpace('Quitting'); return true", 60)
        root = app.until("const ws = orden.workspace, root = ws.activeSpace?.root; return root && ws.tree && ws.tree.path === root ? root : null", 60)
        if not isinstance(root, str):
            wrong.append(f"no space was made before quitting: {root}")
        if not (folder / "running.json").is_file():
            wrong.append(f"the running app has no running.json in {said.unnamed(str(folder))}, so its going cannot be seen")
        if why := quit_as_a_person(process):
            wrong.append(why)
        elif (folder / "running.json").exists():
            wrong.append("the app ended but left its running.json marker behind, as if it had not quit")
        reports, others = said.kept(folder) if folder.is_dir() else ([], [])
        for report in reports:
            wrong.append(f"the app wrote a {report.get('kind')} report while it ran or quit: {said.plain(report.get('summary'))}")
        for name in others:
            if name != "running.json":
                wrong.append(f"{name} in the crash report folder is neither a report nor the running marker")
    finally:
        if process is not None and process.poll() is None:
            ended(process)
        shutil.rmtree(spaces, ignore_errors=True)
        folder.mkdir(parents=True, exist_ok=True)
        for one in aside.iterdir():
            if not (folder / one.name).exists():
                shutil.copy2(one, folder / one.name)
        shutil.rmtree(aside, ignore_errors=True)
    for one in wrong:
        print(f"::error::{one}", flush=True)
    if not wrong:
        print("the app quit as a person quits it, ended with 0 and left no marker and no report", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
