from __future__ import annotations
import os
import pathlib
import sys
import tempfile

room = pathlib.Path(tempfile.mkdtemp(prefix="orden-fresh-check-"))
for name in ("HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"):
    os.environ.pop(name, None)
os.environ["HOME"] = os.environ["USERPROFILE"] = str(room)
from fresh_app import fresh, places
from native_app import config_of
wrong: list[str] = []
def planted(identifier: str) -> list[pathlib.Path]:
    kept = places(identifier)
    files = [kept["config"] / "settings.json", kept["data"] / "data.txt", kept["local data"] / "sync" / "account.db", kept["cache"] / "page" / "cached.bin"]
    files += [kept["logs"] / "orden.log", kept["logs"] / "crash-reports" / "report.json"]
    for one in files:
        one.parent.mkdir(parents=True, exist_ok=True)
        one.write_text(identifier, encoding="utf-8")
    return files
def refused(folder: pathlib.Path, files: list[pathlib.Path], why: str) -> None:
    try:
        fresh(folder)
    except SystemExit as said:
        print(f"refused {why}: {said}")
    else:
        wrong.append(f"fresh() cleared {folder}, {why}")
    gone = [str(one) for one in files if not one.exists()]
    if gone:
        wrong.append(f"fresh() refused {why} but removed {', '.join(gone)}")
real = planted("so.orden.Orden")
refused(config_of("so.orden.Orden"), real, "an identifier without probe")
probe = "so.orden.Orden.probe.fresh-check"
kept = places(probe)
files = planted(probe)
refused(room / "elsewhere" / probe, files + real, "a folder that is not the probe's settings folder")
fresh(config_of(probe))
logs = [one for one in files if one.is_relative_to(kept["logs"])]
for one in files:
    if one in logs and not one.exists():
        wrong.append(f"fresh() removed {one.relative_to(room)}, which the job's invariant check reads")
    if one not in logs and one.exists():
        wrong.append(f"fresh() left {one.relative_to(room)} for the next drive")
if not config_of(probe).is_dir() or any(config_of(probe).iterdir()):
    wrong.append("fresh() did not leave an empty settings folder")
if any(not one.exists() for one in real):
    wrong.append("fresh() of a probe app touched the real app's folders")
for one in wrong:
    print(f"::error::{one}")
if not wrong:
    print(f"fresh() clears {', '.join(sorted({str(path.relative_to(room)) for kind, path in kept.items() if kind != 'logs'}))}, keeps {kept['logs'].relative_to(room)} and refuses what is not a probe's")
sys.exit(1 if wrong else 0)
