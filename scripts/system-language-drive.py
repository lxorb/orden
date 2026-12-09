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
import time
from typing import Any
from fresh_app import ended, fresh
from native_app import config_of, endpoint

TOLD = """return { language: window.__ORDEN_LANGUAGE__ ?? null, region: window.__ORDEN_REGION__ ?? null,
  engine: new Intl.DateTimeFormat().resolvedOptions().locale, languages: navigator.languages }"""
def dictionaries(config: pathlib.Path) -> list[Any]:
    found: list[Any] = []
    for kept in config.rglob("Preferences"):
        try:
            said = json.loads(kept.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        listed = said.get("spellcheck", {}).get("dictionaries") if isinstance(said, dict) else None
        if listed is not None:
            found.append(listed)
    return found
def windows_language() -> str:
    said = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-UICulture).Name"], capture_output=True, text=True, check=True)
    return said.stdout.strip()
def once(args: argparse.Namespace, env: dict[str, str], language: str, spelled: list[str] | None) -> dict[str, Any]:
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-language-spaces-"))
    process = subprocess.Popen(
        [str(args.exe)],
        env={**env, "ORDEN_SPACES_DIR": str(spaces)},
        cwd=str(args.exe.parent),
        stdout=open(args.out / f"app-{language}.log", "wb"),
        stderr=subprocess.STDOUT,
    )
    wrong: list[str] = []
    seen: dict[str, Any] = {"wanted": language, "spelled": spelled}
    try:
        app = endpoint(config, process.pid, secret, 20)
        until = time.monotonic() + 90
        while time.monotonic() < until and app.eval("return !!orden.workspace") is not True:
            time.sleep(1)
        seen["told"] = app.eval(TOLD)
        print(f"the app was told {json.dumps(seen['told'])}, the system reads {language}", flush=True)
        if not isinstance(seen["told"], dict) or seen["told"].get("language") != language:
            wrong.append(f"the system reads {language} and the app was told {seen['told']}")
        if spelled is not None:
            until = time.monotonic() + 40
            while time.monotonic() < until and spelled not in dictionaries(config):
                time.sleep(2)
            if spelled not in dictionaries(config):
                ended(process, gentle=True)
            seen["dictionaries"] = dictionaries(config)
            print(f"the engine spells in {seen['dictionaries']}", flush=True)
            if spelled not in seen["dictionaries"]:
                wrong.append(f"the system reads {language} and the engine spells in {seen['dictionaries']}, not {spelled}")
    finally:
        ended(process, gentle=True)
        shutil.rmtree(spaces, ignore_errors=True)
    seen["wrong"] = wrong
    return seen
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("system-language"))
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    env = {key: value for key, value in os.environ.items() if key not in ("LANGUAGE", "LC_ALL", "LC_MESSAGES")}
    seen: list[dict[str, Any]] = []
    if sys.platform == "darwin":
        subprocess.run(["defaults", "write", args.identifier, "AppleLanguages", "-array", "gsw-CH"], check=True)
        try:
            seen.append(once(args, env, "gsw-CH", None))
        finally:
            subprocess.run(["defaults", "delete", args.identifier, "AppleLanguages"], check=False)
    elif sys.platform == "win32":
        seen.append(once(args, env, windows_language(), None))
    else:
        for locale, language in [("de_CH.UTF-8", "de-CH"), ("gsw_CH.UTF-8", "gsw-CH")]:
            seen.append(once(args, {**env, "LANG": locale}, language, ["de-DE"]))
    wrong = [one for each in seen for one in each["wrong"]]
    (args.out / "seen.json").write_text(json.dumps(seen, indent=1), encoding="utf-8")
    for one in wrong:
        print(f"::error::{one}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
