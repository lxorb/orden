import argparse, json, os, secrets, subprocess, tempfile, time
from fresh_app import ended, fresh, places
from native_app import config_of, endpoint
P = argparse.ArgumentParser()
P.add_argument("--exe"); P.add_argument("--identifier")
A = P.parse_args()
config, at = config_of(A.identifier), places(A.identifier)
fresh(config)
env = {**os.environ, "ORDEN_SPACES_DIR": tempfile.mkdtemp(prefix="orden-seen-"), "ORDEN_ENROLL_HOME": tempfile.mkdtemp(prefix="orden-home-")}
for start in range(3):
    left = at["cache"] / "carried" / "1"
    left.mkdir(parents=True, exist_ok=True)
    (left / "x").write_text("x", encoding="utf-8")
    secret = secrets.token_hex(32)
    config.mkdir(parents=True, exist_ok=True)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    process = subprocess.Popen([A.exe], env=env)
    app = endpoint(config, process.pid, secret, 20, 120, tell=False, key=False)
    app.up(25)
    time.sleep(8)
    print(f"START {start} the carried folder is {'still there' if left.exists() else 'gone'}", flush=True)
    ended(process)
seen = 0
for log in sorted(at["logs"].glob("orden.log*")):
    lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
    seen += len(lines)
    print(f"READ {log.name} {len(lines)} lines", *(one for one in lines if "stall: " in one), sep="\n", flush=True)
assert seen, "no log was read"
