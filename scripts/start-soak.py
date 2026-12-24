from __future__ import annotations
import argparse, json, os, pathlib, secrets, signal, subprocess, tempfile, time
from fresh_app import ended, fresh, places
from native_app import config_of, endpoint, quit_as_a_person, stacks
P = argparse.ArgumentParser()
P.add_argument("--exe"); P.add_argument("--identifier"); P.add_argument("--minutes", type=float); P.add_argument("--seed", type=int)
A = P.parse_args()
config = config_of(A.identifier)
env = {**os.environ, "ORDEN_SPACES_DIR": tempfile.mkdtemp(prefix="orden-start-")}
stop, starts, bad = time.monotonic() + A.minutes * 60, 0, 0
def told():
    for log in sorted(places(A.identifier)["logs"].glob("orden.log*")):
        lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
        print(f"READ {log.name} {len(lines)} lines", *(one for one in lines if "stall: " in one), sep="\n", flush=True)
while time.monotonic() < stop and bad < 4:
    if starts % 25 == 0:
        told()
        fresh(config)
        print(f"---- fresh at {starts}", flush=True)
    secret = secrets.token_hex(32)
    config.mkdir(parents=True, exist_ok=True)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    process = subprocess.Popen([A.exe], env=env, start_new_session=True)
    starts += 1
    try:
        app = endpoint(config, process.pid, secret, 20, 120, tell=False, key=False)
        app.up(25)
        time.sleep(0.5 if A.seed == 2 else 2)
        if starts % 2:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(15)
            why = None
        else:
            why = quit_as_a_person(process, 20)
    except SystemExit as error:
        why = str(error)
    if why:
        bad += 1
        print(f"==== start {starts} pid {process.pid}: {why}", flush=True)
        if process.poll() is None:
            print(stacks(process.pid), flush=True)
        log = places(A.identifier)["logs"] / "orden.log"
        print("-- orden.log", *log.read_text(encoding="utf-8", errors="replace").splitlines()[-20:], sep="\n", flush=True)
        for one in sorted((places(A.identifier)["logs"] / "crash-reports").glob("*.json"), key=lambda one: one.stat().st_mtime)[-2:]:
            print("-- report", one.read_text(encoding="utf-8")[:40000], flush=True)
    ended(process)
told()
print(f"SOAK {starts} starts, {bad} bad", flush=True)
raise SystemExit(1 if bad else 0)
