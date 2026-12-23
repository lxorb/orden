from __future__ import annotations
import os
import pathlib
import shutil
import stat
import subprocess
import sys
import tempfile
import fresh_app
from fresh_app import fresh, places

PROBE = "so.orden.Orden.probe.fresh-check"
REAL = "so.orden.Orden"
wrong: list[str] = []
def room() -> pathlib.Path:
    made = pathlib.Path(tempfile.mkdtemp(prefix="orden-fresh-check-")).resolve()
    for name in ("HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"):
        os.environ.pop(name, None)
    os.environ["HOME"] = os.environ["USERPROFILE"] = str(made)
    return made
def planted(identifier: str) -> list[pathlib.Path]:
    kept = places(identifier)
    files = [kept["config"] / "settings.json", kept["data"] / "data.txt", kept["local data"] / "sync" / "account.db", kept["cache"] / "page" / "cached.bin"]
    files += [kept["logs"] / "orden.log", kept["logs"] / "crash-reports" / "report.json"]
    for one in files:
        one.parent.mkdir(parents=True, exist_ok=True)
        one.write_text(identifier, encoding="utf-8")
    return files
def precious(home: pathlib.Path) -> tuple[pathlib.Path, list[pathlib.Path]]:
    folder = home / "precious"
    files = [folder / "note.md", folder / "sync" / "keep.db"]
    for one in files:
        one.parent.mkdir(parents=True, exist_ok=True)
        one.write_text("keep", encoding="utf-8")
    return folder, files
def state(one: pathlib.Path) -> tuple[int, bytes | None] | None:
    if not one.exists():
        return None
    return stat.S_IMODE(os.stat(one).st_mode), one.read_bytes() if one.is_file() else None
def everything(home: pathlib.Path) -> set[str]:
    return {str(one.relative_to(home)) for one in home.rglob("*")}
def refused(system: str, why: str, folder: pathlib.Path, real: bool = False) -> None:
    home = pathlib.Path(os.environ["HOME"])
    before = everything(home)
    try:
        fresh(folder, real=real)
    except SystemExit as said:
        print(f"{system}: refused {why}: {said}")
    else:
        wrong.append(f"{system}: fresh() cleared {folder}, {why}")
    gone = sorted(before - everything(home))
    if gone:
        wrong.append(f"{system}: fresh() refused {why} but removed {', '.join(gone[:5])}")
def linked(link: pathlib.Path, to: pathlib.Path) -> None:
    if link.exists():
        shutil.move(str(link), str(to))
    link.parent.mkdir(parents=True, exist_ok=True)
    link.symlink_to(to, target_is_directory=True)
def table(system: str) -> None:
    fresh_app.SYSTEM = system
    home = room()
    planted(REAL)
    planted(PROBE)
    for bad in ("..", ".", "", "a/b", "a\\..", " ", "-x"):
        refused(system, f"the identifier {bad!r} with real", places(PROBE)["config"].parent / bad, real=True)
    refused(system, "an identifier without probe", places(REAL)["config"])
    refused(system, "a folder that is not the probe's settings folder", home / "elsewhere" / PROBE)
    shutil.rmtree(home, ignore_errors=True)
    for kind in ("data", "local data", "cache"):
        home = room()
        planted(PROBE)
        outside, _ = precious(home)
        linked(places(PROBE)[kind], outside)
        refused(system, f"a {kind} folder that is a link", places(PROBE)["config"])
        shutil.rmtree(home, ignore_errors=True)
    home = room()
    planted(PROBE)
    outside, _ = precious(home)
    linked(places(PROBE)["config"].parent, outside)
    refused(system, "a settings folder below a link", places(PROBE)["config"])
    shutil.rmtree(home, ignore_errors=True)
    home = room()
    real = planted(REAL)
    files = planted(PROBE)
    outside, keep = precious(home)
    inner = places(PROBE)["cache"] / "page" / "out"
    inner.symlink_to(outside, target_is_directory=True)
    kept = places(PROBE)
    locked = kept["data"] / "opencode" / "config"
    for one in (locked / "package.json", locked / "node_modules" / "settled"):
        one.parent.mkdir(parents=True, exist_ok=True)
        one.write_text(PROBE, encoding="utf-8")
        files.append(one)
    os.chmod(locked, stat.S_IREAD | stat.S_IEXEC)
    pointed = inner.parent / "note.md"
    pointed.symlink_to(keep[0])
    files.append(pointed)
    os.chmod(keep[0], 0o400)
    os.chmod(outside, 0o500)
    held = {one: state(one) for one in (outside, *keep)}
    fresh(kept["config"])
    if any(state(one) != was for one, was in held.items()):
        wrong.append(f"{system}: fresh() changed the mode or content of what a link inside the probe's folders points to")
    os.chmod(outside, 0o700)
    os.chmod(keep[0], 0o600)
    logs = [one for one in files if one.is_relative_to(kept["logs"])]
    for one in files:
        if one in logs and not one.exists():
            wrong.append(f"{system}: fresh() removed {one.relative_to(home)}, which the end of a drive reads")
        if one not in logs and one.exists():
            wrong.append(f"{system}: fresh() left {one.relative_to(home)} for the next drive")
    if inner.exists() or inner.is_symlink():
        wrong.append(f"{system}: fresh() left the link {inner.relative_to(home)}")
    if any(not one.exists() for one in keep):
        wrong.append(f"{system}: fresh() followed a link inside the probe's folders and removed what it points to")
    if not kept["config"].is_dir() or any(kept["config"].iterdir()):
        wrong.append(f"{system}: fresh() did not leave an empty settings folder")
    if any(not one.exists() for one in real):
        wrong.append(f"{system}: fresh() of a probe app touched the real app's folders")
    print(f"{system}: fresh() clears {', '.join(sorted({str(path.relative_to(home)) for kind, path in kept.items() if kind != 'logs'}))}, keeps {kept['logs'].relative_to(home)}")
    shutil.rmtree(home, ignore_errors=True)
BREAKS = f"""import fresh_app
kept = fresh_app.reports_of({PROBE!r}) / ("a" * 32 + ".json")
kept.parent.mkdir(parents=True, exist_ok=True)
kept.write_text('{{"kind": "invariant", "summary": "a rule"}}', encoding="utf-8")
"""
def judged() -> None:
    home = room()
    for how, asked, due in (
        ("a drive during which a rule broke", ["-c", BREAKS], 1),
        ("the next drive", ["-c", "import fresh_app"], 0),
        ("a launcher that asks at its end", ["fresh_app.py"], 1),
    ):
        code = subprocess.run([sys.executable, *asked], cwd=pathlib.Path(__file__).parent, capture_output=True, check=False, timeout=60).returncode
        if code != due:
            wrong.append(f"{how} ended with {code}, not {due}")
    shutil.rmtree(home, ignore_errors=True)
judged()
for system in ("linux", "darwin", "win32"):
    table(system)
for one in wrong:
    print(f"::error::{one}")
sys.exit(1 if wrong else 0)
