from __future__ import annotations
import atexit
import contextlib
import glob
import json
import os
import pathlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

SYSTEM = sys.platform
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
if sys.platform == "win32":
    tempfile.tempdir = str(pathlib.Path(tempfile.gettempdir()).resolve())
def spaces_folder(name: str) -> pathlib.Path:
    return pathlib.Path(tempfile.mkdtemp(prefix=f"orden-{name}-spaces-"))
def places(identifier: str) -> dict[str, pathlib.Path]:
    home = pathlib.Path.home()
    if SYSTEM == "darwin":
        support = home / "Library" / "Application Support"
        roots = {"config": support, "data": support, "local data": support, "cache": home / "Library" / "Caches"}
        logs = home / "Library" / "Logs" / identifier
    elif SYSTEM == "win32":
        roaming = pathlib.Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming")
        local = pathlib.Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local")
        roots = {"config": roaming, "data": roaming, "local data": local, "cache": local}
        logs = local / identifier / "logs"
    else:
        data = pathlib.Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share")
        roots = {
            "config": pathlib.Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config"),
            "data": data,
            "local data": data,
            "cache": pathlib.Path(os.environ.get("XDG_CACHE_HOME") or home / ".cache"),
        }
        logs = data / identifier / "logs"
    return {**{kind: root / identifier for kind, root in roots.items()}, "logs": logs}
def reports_of(identifier: str) -> pathlib.Path:
    return places(identifier)["logs"] / "crash-reports"
def _kept() -> set[str]:
    return set(glob.glob(str(reports_of("so.orden.*") / f"{'[0-9a-f]' * 32}.json")))
BROKEN: set[str] = set()
_told = set() if __name__ == "__main__" else _kept()
def heard() -> None:
    for path in sorted(_kept() - _told):
        _told.add(path)
        try:
            report = json.loads(pathlib.Path(path).read_text(encoding="utf-8"))
            kind, summary = report["kind"], report["summary"]
        except FileNotFoundError:
            continue
        except Exception as error:
            kind, summary = "invariant", f"a report that cannot be read, {path}: {error!r}"
        print(f"the app kept a report of kind {kind}: {summary}", flush=True)
        if kind == "invariant":
            BROKEN.add(summary)
def emptied(reports: pathlib.Path) -> None:
    heard()
    shutil.rmtree(reports, ignore_errors=True)
    reports.mkdir(parents=True, exist_ok=True)
@atexit.register
def _judged() -> None:
    heard()
    for name in sorted(BROKEN):
        print(f"::error::the app found an invariant broken: {name}", flush=True)
    if BROKEN:
        os._exit(1)
def _linked(path: pathlib.Path) -> bool:
    return path.is_symlink() or getattr(os.path, "isjunction", lambda _: False)(path)
def _owned(folder: pathlib.Path, real: bool) -> tuple[list[pathlib.Path], pathlib.Path]:
    identifier = folder.name
    if not NAME.fullmatch(identifier) or identifier in (".", ".."):
        raise SystemExit(f"{folder}: {identifier!r} is not one plain name: refusing to clear anything")
    if "probe" not in identifier and not real:
        raise SystemExit(f"{identifier} is not a probe identifier: refusing to clear its folders")
    kept = places(identifier)
    if folder != kept["config"]:
        raise SystemExit(f"{folder} is not where {identifier} keeps its settings ({kept['config']}): refusing to clear it")
    home = pathlib.Path.home()
    owned = sorted({path for kind, path in kept.items() if kind != "logs"})
    for path in owned:
        root = path.parent
        chain = {path, root, *(up for up in root.parents if up != home and up.is_relative_to(home))}
        linked = sorted(str(one) for one in chain if _linked(one))
        if linked:
            raise SystemExit(f"{identifier}: {', '.join(linked)} is a link: refusing to clear {path}")
        inside, base = path.resolve(), root.resolve()
        if inside == base or not inside.is_relative_to(base):
            raise SystemExit(f"{identifier}: {path} is not a folder strictly inside {root}: refusing to clear it")
    return owned, kept["logs"]
def _left(folder: pathlib.Path, keep: pathlib.Path) -> list[pathlib.Path]:
    if folder == keep or not (folder.exists() or _linked(folder)):
        return []
    if not _linked(folder) and folder.is_dir() and keep.is_relative_to(folder):
        return [one for child in folder.iterdir() for one in _left(child, keep)]
    return [folder]
def _opened(path: pathlib.Path) -> None:
    if not _linked(path):
        with contextlib.suppress(OSError):
            mode = os.stat(path).st_mode
            os.chmod(path, stat.S_IMODE(mode) | (stat.S_IRWXU if stat.S_ISDIR(mode) else stat.S_IWUSR))
def _gone(path: pathlib.Path) -> None:
    if _linked(path):
        with contextlib.suppress(OSError):
            path.unlink()
        with contextlib.suppress(OSError):
            os.rmdir(path)
        return
    _opened(path)
    for root, dirs, files in os.walk(path):
        for name in dirs + files:
            _opened(pathlib.Path(root, name))
        dirs[:] = [name for name in dirs if not _linked(pathlib.Path(root, name))]
    if path.is_dir():
        shutil.rmtree(path, ignore_errors=True)
    else:
        path.unlink(missing_ok=True)
def fresh(folder: pathlib.Path, seconds: float = 30, real: bool = False) -> None:
    owned, logs = _owned(folder, real)
    until = time.monotonic() + seconds
    while left := [one for path in owned for one in _left(path, logs)]:
        if time.monotonic() > until:
            raise SystemExit(f"{folder.name}: could not clear {', '.join(map(str, left[:5]))} in {seconds:.0f} s")
        for one in left:
            _gone(one)
        if any(one.exists() or _linked(one) for one in left):
            time.sleep(0.5)
    folder.mkdir(parents=True, exist_ok=True)
def ended(process: subprocess.Popen[bytes], seconds: float = 20, gentle: bool = False) -> None:
    if sys.platform == "win32" and process.poll() is None:
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False)
    elif gentle and process.poll() is None:
        process.terminate()
        try:
            process.wait(seconds)
            return
        except subprocess.TimeoutExpired:
            pass
    process.kill()
    process.wait(seconds)
