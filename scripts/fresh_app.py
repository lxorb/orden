from __future__ import annotations
import os
import pathlib
import shutil
import subprocess
import sys
import time

def places(identifier: str) -> dict[str, pathlib.Path]:
    home = pathlib.Path.home()
    if sys.platform == "darwin":
        support = home / "Library" / "Application Support"
        roots = {"config": support, "data": support, "local data": support, "cache": home / "Library" / "Caches"}
        logs = home / "Library" / "Logs" / identifier
    elif sys.platform == "win32":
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
def _left(folder: pathlib.Path, keep: pathlib.Path) -> list[pathlib.Path]:
    if folder == keep or not folder.exists():
        return []
    if keep.is_relative_to(folder) and folder.is_dir():
        return [one for child in folder.iterdir() for one in _left(child, keep)]
    return [folder]
def fresh(folder: pathlib.Path, seconds: float = 30, real: bool = False) -> None:
    identifier = folder.name
    if "probe" not in identifier and not real:
        raise SystemExit(f"{identifier} is not a probe identifier: refusing to clear its folders")
    kept = places(identifier)
    if folder != kept["config"]:
        raise SystemExit(f"{folder} is not where {identifier} keeps its settings ({kept['config']}): refusing to clear it")
    owned = sorted({path for kind, path in kept.items() if kind != "logs"})
    until = time.monotonic() + seconds
    while left := [one for path in owned for one in _left(path, kept["logs"])]:
        if time.monotonic() > until:
            raise SystemExit(f"{identifier}: could not clear {', '.join(map(str, left[:5]))} in {seconds:.0f} s")
        for one in left:
            if one.is_dir() and not one.is_symlink():
                shutil.rmtree(one, ignore_errors=True)
            else:
                one.unlink(missing_ok=True)
        if any(one.exists() for one in left):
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
