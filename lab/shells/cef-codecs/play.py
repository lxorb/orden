#!/usr/bin/env python3
"""Plays a page in CEF's own sample app and prints what the engine could do: page/index.html,
or the one that PLAY_PAGE names, whose report judge.py reads. With PLAY_MINUTES, play.html plays
one film (PLAY_FILM) for so long, and growth.py (it needs psutil) looks at what the processes hold.

    play.py <platform> <version> <case> <out dir>

case: official   the sample app as cef-builds.spotifycdn.com ships it
      flags      the same with every media switch that sounds like it could help
      a URL      the same app, its engine replaced by that minimal distribution (or a local file)

The sample app and the engine are of one version, so nothing else differs.
"""
import ctypes
import functools
import hashlib
import http.server
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.parse
import urllib.request

import websocket

HERE = pathlib.Path(__file__).resolve().parent
PAGE = os.environ.get("PLAY_PAGE", "index.html")
MINUTES = int(os.environ.get("PLAY_MINUTES") or 0)
FILM = os.environ.get("PLAY_FILM") or "long.mp4"
INDEX = "https://cef-builds.spotifycdn.com/"
FLAGS = [
    "--enable-features=PlatformHEVCDecoderSupport,VaapiVideoDecodeLinuxGL,AcceleratedVideoDecodeLinuxGL,"
    "AcceleratedVideoDecodeLinuxZeroCopyGL,MediaFoundationClearPlayback,MediaFoundationD3D11VideoCapture",
    "--ignore-gpu-blocklist",
    "--enable-accelerated-video-decode",
]


def fetch(url, to, digest=None, kind="sha1"):
    with urllib.request.urlopen(url, timeout=120) as source, open(to, "wb") as file:
        shutil.copyfileobj(source, file, 1 << 20)
    if digest:
        found = hashlib.new(kind, to.read_bytes()).hexdigest()
        assert found == digest, f"{url}: {found}, not {digest}"


def unpack(archive, to):
    to.mkdir(parents=True)
    with tarfile.open(archive) as tar:
        tar.extractall(to, filter="data" if sys.platform != "darwin" else "tar")
    return next(p for p in to.iterdir() if p.is_dir())


def official(platform, version, work):
    index = json.load(urllib.request.urlopen(INDEX + "index.json", timeout=60))
    one = next(v for v in index[platform]["versions"] if v["cef_version"].split("+")[0] == version)
    file = next(f for f in one["files"] if f["type"] == "client")
    fetch(INDEX + urllib.parse.quote(file["name"]), work / "client.tar.bz2", file["sha1"])
    return unpack(work / "client.tar.bz2", work / "client")


def replace(root, engine, work):
    """The engine's files over the sample app's."""
    if engine.startswith("https:"):
        archive = work / "engine.tar.bz2"
        name = urllib.parse.quote(engine, safe=":/%")
        digest = urllib.request.urlopen(name + ".sha256", timeout=60).read().decode().split()[0]
        fetch(name, archive, digest, "sha256")
    else:
        archive = next(pathlib.Path().glob(engine))
    print("engine", archive.stat().st_size, hashlib.sha256(archive.read_bytes()).hexdigest())
    new = unpack(archive, work / "engine")
    if sys.platform == "darwin":
        name = "Chromium Embedded Framework.framework"
        for old in list(root.rglob(name)):
            if old.is_dir() and not old.is_symlink():
                shutil.rmtree(old)
                shutil.copytree(new / "Release" / name, old, symlinks=True)
        for app in root.rglob("*.app"):
            if app.parent.name == "Release":
                subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(app)], check=True)
        return
    for part in ("Release", "Resources"):
        shutil.copytree(new / part, root / "Release", dirs_exist_ok=True)


def sample(root):
    for name in ("cefclient", "cefsimple"):
        for path in (f"Release/{name}.exe", f"Release/{name}", f"Release/{name}.app/Contents/MacOS/{name}"):
            if (root / path).is_file():
                return root / path
    print(*sorted(p.relative_to(root) for p in root.rglob("*") if p.is_file()), sep="\n")
    sys.exit("no sample app in the distribution")


class Files(http.server.SimpleHTTPRequestHandler):
    """In parts, as the player asks for them; without that nobody can seek."""

    def log_message(self, *_):
        pass

    def do_GET(self):
        file = pathlib.Path(self.translate_path(self.path))
        if not file.is_file():
            return self.send_error(404)
        data = file.read_bytes()
        wanted = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        first = int(wanted[1]) if wanted else 0
        last = min(int(wanted[2] or len(data)), len(data) - 1) if wanted else len(data) - 1
        self.send_response(206 if wanted else 200)
        if wanted:
            self.send_header("Content-Range", f"bytes {first}-{last}/{len(data)}")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Type", self.guess_type(str(file)))
        self.send_header("Content-Length", str(last + 1 - first))
        self.end_headers()
        try:
            self.wfile.write(data[first : last + 1])
        except ConnectionError:
            pass


def call(socket, method, **params):
    call.id += 1
    socket.send(json.dumps({"id": call.id, "method": method, "params": params}))
    while True:
        answer = json.loads(socket.recv())
        if answer.get("method") == "Media.playerPropertiesChanged":
            player = call.players.setdefault(answer["params"]["playerId"], {})
            player.update({p["name"]: p["value"] for p in answer["params"]["properties"]})
        if answer.get("id") == call.id:
            assert "error" not in answer, answer
            return answer["result"]


call.id = 0
call.players = {}


def page(port, seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            for one in json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=5)):
                if one["type"] == "page" and PAGE in one["url"]:
                    return one["webSocketDebuggerUrl"]
        except OSError:
            pass
        time.sleep(0.5)
    return None


def renderers(port):
    """The processes that run pages, as the engine names them."""
    address = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=5))["webSocketDebuggerUrl"]
    socket = websocket.create_connection(address, timeout=30)
    try:
        return [one["id"] for one in call(socket, "SystemInfo.getProcessInfo")["processInfo"] if one["type"] == "renderer"]
    finally:
        socket.close()


def confined(pid):
    """What the system itself says about the sandbox of a process: whether it is in one, and the words for it."""
    if sys.platform == "linux":
        said = dict(line.split(":", 1) for line in pathlib.Path(f"/proc/{pid}/status").read_text().splitlines())
        filters, inside = said["Seccomp"].strip(), len(said["NSpid"].split()) > 1
        return filters == "2" and inside, f"seccomp {filters}, {'own' if inside else 'no own'} process namespace"
    if sys.platform == "darwin":
        answer = ctypes.CDLL("/usr/lib/libSystem.dylib").sandbox_check(pid, None, 0)
        return answer == 1, f"sandbox_check {answer}"
    return integrity(pid)


def integrity(pid):
    kernel, advapi = ctypes.WinDLL("kernel32", use_last_error=True), ctypes.WinDLL("advapi32", use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    advapi.GetSidSubAuthority.restype = ctypes.POINTER(ctypes.c_uint32)
    advapi.GetSidSubAuthorityCount.restype = ctypes.POINTER(ctypes.c_ubyte)
    query_limited, token_query, token_integrity_level = 0x1000, 0x8, 25
    process, token, size = ctypes.c_void_p(kernel.OpenProcess(query_limited, False, pid)), ctypes.c_void_p(), ctypes.c_uint32()
    buffer = ctypes.create_string_buffer(256)
    if not (process and advapi.OpenProcessToken(process, token_query, ctypes.byref(token))
            and advapi.GetTokenInformation(token, token_integrity_level, buffer, len(buffer), ctypes.byref(size))):
        raise ctypes.WinError(ctypes.get_last_error())
    sid = ctypes.c_void_p.from_buffer(buffer)
    level = advapi.GetSidSubAuthority(sid, advapi.GetSidSubAuthorityCount(sid)[0] - 1)[0]
    # A page starts with 0x1000 and drops to 0 when its sandbox closes; an ordinary program has 0x2000.
    return level == 0, f"integrity level {level:#x}"


def main():
    platform, version, case, out = sys.argv[1:]
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    work = pathlib.Path(tempfile.mkdtemp(prefix="cef-play-"))
    root = official(platform, version, work)
    if case not in ("official", "flags"):
        replace(root, case, work)
    app = sample(root)
    if "PLAY_NO_SYSTEM" in os.environ:  # As on a Linux without FFmpeg: empty files are found first.
        for one in range(58, 64):
            (app.parent / f"libavcodec.so.{one}").touch()

    handler = functools.partial(Files, directory=HERE / "page")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    port = 9333
    command = [str(app), f"--url=http://127.0.0.1:{server.server_port}/{PAGE}{f'?minutes={MINUTES}&film={FILM}' if MINUTES else ''}", f"--remote-debugging-port={port}",
               "--remote-allow-origins=*", f"--cache-path={work / 'profile'}", f"--root-cache-path={work / 'profile'}",
               "--autoplay-policy=no-user-gesture-required", "--no-first-run", "--use-mock-keychain",
               *(FLAGS if case == "flags" else []), *os.environ.get("PLAY_FLAGS", "").split()]
    if sys.platform == "linux":
        app.chmod(0o755)
        command += ["--ozone-platform=x11"]
        # As a package installs it: the engine's own helper, which belongs to root and runs as root.
        helper = app.parent / "chrome-sandbox"
        subprocess.run(["sudo", "chown", "root:root", str(helper)], check=True)
        subprocess.run(["sudo", "chmod", "4755", str(helper)], check=True)
    print(*command)
    env = {**os.environ, "LD_LIBRARY_PATH": str(app.parent)}
    log = open(out / "app.log", "wb")
    process = subprocess.Popen(command, cwd=app.parent, env=env, stdout=log, stderr=subprocess.STDOUT)
    wrong = []
    try:
        address = page(port, 90)
        if not address:
            log.flush()
            sys.exit(f"the page never came (exit {process.poll()})\n" + (out / "app.log").read_text(errors="replace")[-4000:])
        socket = websocket.create_connection(address, timeout=400 + 60 * MINUTES)
        call(socket, "Media.enable")
        # The page may still be loading when its address is already known.
        for _ in range(60):
            ready = call(socket, "Runtime.evaluate", expression="document.readyState === 'complete' && !!window.report")
            if ready["result"].get("value"):
                break
            time.sleep(0.5)
        if MINUTES:
            import growth
            held = growth.Growth(process.pid)
        answer = call(socket, "Runtime.evaluate", expression="window.report", awaitPromise=True, returnByValue=True)
        if MINUTES:
            rows, wrong = held.end()
            (out / "growth.json").write_text(json.dumps(rows, indent=1))
        report = answer["result"].get("value") or sys.exit(str(answer))
        names = ("kFrameUrl", "kVideoDecoderName", "kIsPlatformVideoDecoder", "kAudioDecoderName", "kIsPlatformAudioDecoder", "kRendererName")
        report["decoders"] = [{n[1:]: one[n] for n in names[1:] if n in one} for one in call.players.values()]
        report["asked"] = {"platform": platform, "version": version, "case": case}
        found = [confined(pid) for pid in renderers(port)]
        report["sandbox"] = [words for _, words in found]
        print("sandbox of the pages:", *report["sandbox"], sep="\n  ")
        if not found or not all(right for right, _ in found):
            sys.exit("a page runs outside the sandbox")
        shot = call(socket, "Page.captureScreenshot", format="png")
        import base64
        (out / "page.png").write_bytes(base64.b64decode(shot["data"]))
    finally:
        process.kill()
    (out / "report.json").write_text(json.dumps(report, indent=1))
    if PAGE != "index.html":
        judged = subprocess.run([sys.executable, HERE / "judge.py", out]).returncode
        sys.exit("\n".join(wrong) or judged)
    print(json.dumps(report, indent=1))
    plays = all(report[k]["error"] is None and report[k]["frames"] > 0 and {"red", "green", "blue"} <= set(report[k]["colours"]) for k in ("clip", "gif", "mseClip"))
    plays = plays and report["clip"]["audioBytes"] > 0 and abs(report["aac"]["hertz"] - 440) < 10
    webm = report["webm"]["frames"] > 0 and {"red", "green", "blue"} <= set(report["webm"]["colours"])
    line = f"{platform} {version} {case.rsplit('/', 1)[-1]}: H.264/AAC {'PLAYS' if plays else 'does not play'}, WebM {'plays' if webm else 'does not play'}"
    print(line)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            summary.write(line + "\n")
    if case == "flags" or "PLAY_NO_SYSTEM" in os.environ:  # Only questions, nothing to ship.
        return
    sys.exit(0 if webm and plays == (case != "official") else "not as expected")


main()
