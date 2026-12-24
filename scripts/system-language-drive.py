from __future__ import annotations
import argparse
import json
import pathlib
import subprocess
import sys
from typing import Any
from fresh_app import ended, fresh
from native_app import Driven, run, waited

TOLD = """return { language: window.__ORDEN_LANGUAGE__ ?? null, region: window.__ORDEN_REGION__ ?? null,
  engine: new Intl.DateTimeFormat().resolvedOptions().locale, languages: navigator.languages }"""
def windows_language() -> str:
    said = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-UICulture).Name"], capture_output=True, text=True, check=True)
    return said.stdout.strip()
def once(app: Driven, out: pathlib.Path, language: str, spelled: list[str] | None) -> dict[str, Any]:
    assert app.config is not None
    fresh(app.config)
    app.output = open(out / f"app-{language}.log", "wb")
    app.start()
    seen: dict[str, Any] = {"wanted": language, "spelled": spelled, "told": app.eval(TOLD)}
    print(f"the app was told {json.dumps(seen['told'])}, the system reads {language}", flush=True)
    if not isinstance(seen["told"], dict) or seen["told"].get("language") != language:
        app.wrong.append(f"the system reads {language} and the app was told {seen['told']}")
    if spelled is not None:
        waited(lambda: spelled in app.dictionaries(), 40)
    ended(app.process, gentle=True)
    if spelled is not None:
        seen["dictionaries"] = app.dictionaries()
        print(f"the engine spells in {seen['dictionaries']}", flush=True)
        if spelled not in seen["dictionaries"]:
            app.wrong.append(f"the system reads {language} and the engine spells in {seen['dictionaries']}, not {spelled}")
    return seen
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    for one in ("LANGUAGE", "LC_ALL", "LC_MESSAGES"):
        app.env.pop(one, None)
    if sys.platform == "darwin":
        app.ends.append(lambda: subprocess.run(["defaults", "delete", args.identifier, "AppleLanguages"], check=False))
        subprocess.run(["defaults", "write", args.identifier, "AppleLanguages", "-array", "gsw-CH"], check=True)
        seen = [once(app, args.out, "gsw-CH", None)]
    elif sys.platform == "win32":
        seen = [once(app, args.out, windows_language(), None)]
    else:
        seen = []
        for locale, language in [("de_CH.UTF-8", "de-CH"), ("gsw_CH.UTF-8", "gsw-CH")]:
            app.env["LANG"] = locale
            seen.append(once(app, args.out, language, ["de-DE"]))
    (args.out / "seen.json").write_text(json.dumps(seen, indent=1), encoding="utf-8")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("system-language")))
