#!/usr/bin/env python3
"""compare.py <probe> <samples>: what the system's decoders make of each clip, against FFmpeg's own.

H.264 is exact, so every byte of every picture has to be the same. Sound may differ by less
than a 16-bit step. In HE-AAC v2 the second channel is made up from the first, and decoders do
that in their own ways: there the difference has to stay small beside the sound (-25 dB). A damaged file only has to leave the program alive.
"""
import array
import math
import pathlib
import re
import subprocess
import sys

probe, samples = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2])
bad = 0


def run(clip, *options):
    out = samples / (clip.name + ".out")
    out.unlink(missing_ok=True)
    try:
        done = subprocess.run([probe, clip, out, *options], capture_output=True, text=True, timeout=120)
        return done.returncode, done.stdout, out.read_bytes() if out.exists() else b""
    except subprocess.TimeoutExpired:
        return "timeout", "", b""


def say(good, name, text):
    global bad
    bad += not good
    print("ok  " if good else "BAD ", f"{name:24}", text, flush=True)


def floats(data):
    return array.array("f", data[: len(data) // 4 * 4])


def difference(got, want):
    """The shift of what came out, in values, and the largest difference then."""
    best = (None, 9.0)
    for shift in (0, 1024, 2048, -1024, -2048, 4096, -4096):
        for channels in (1, 2, 6):
            s = shift * channels
            a, b = (got[s:], want) if s >= 0 else (got, want[-s:])
            n = min(len(a), len(b))
            if n < 40000:
                continue
            step = max(1, n // 20000)
            worst = max(abs(a[i] - b[i]) for i in range(0, n, step))
            if worst < best[1]:
                best = (s, worst)
    return best


PICTURES = sys.platform == "win32"  # on macOS Chromium asks for them itself
for clip in sorted(set(samples.glob("*.mp4" if PICTURES else "-")) - {samples / "hd.mp4"}) + sorted(samples.glob("*.m4a")):
    code, text, got = run(clip)
    last = text.strip().splitlines()[-1] if text.strip() else ""
    formats = sorted({re.sub(r" (pts|packet|samples) -?\d+", "", l) for l in text.splitlines() if re.match("sound|picture", l)})
    opened = re.search(r"codec .*", text)
    print(f"\n{clip.name}: {opened and opened[0]}\n     {formats}")
    if clip.name == "ten-bit.mp4":
        say(code in (0, 3) and not got, clip.name, f"refused: exit {code}, {len(got)} bytes, {last}")
        continue
    want = pathlib.Path(str(clip) + ".raw").read_bytes()
    times = [int(t) for t in re.findall(r"pts (-?\d+)", text)]
    late = [int(p) for p in re.findall(r"(?:sound|picture) .*packet (\d+)", text)]
    order = all(a < b for a, b in zip(times, times[1:]))
    if clip.suffix == ".mp4":
        first = next((i for i in range(0, len(want), 4096) if got[i : i + 4096] != want[i : i + 4096]), None)
        say(code == 0 and got == want and order, clip.name,
            f"{'the same bytes' if got == want else f'{len(got)} bytes for {len(want)}, first difference at {first}'}, times in order: {order}, first picture with packet {late[:1]}; {last}")
    else:
        mine, theirs = floats(got), floats(want)
        shift, worst = difference(mine, theirs)
        power = sum(b * b for b in theirs[::7]) or 1
        apart = 10 * math.log10(max(sum((a - b) ** 2 for a, b in zip(mine[::7], theirs[::7])), 1e-30) / power)
        say(code == 0 and shift == 0 and len(got) == len(want) and (apart < -25 if clip.name == "he2.m4a" else worst < 1 / 32768) and order, clip.name,
            f"{len(got) // 4} values for {len(want) // 4}, moved by {shift}, largest difference {worst:.2e}, {apart:.0f} dB, times {times[:3]}, with packets {late[:3]}; {last}")
    code, text, _ = run(clip, "0", "broken")
    say(code == 0, clip.name + " broken", f"exit {code}; {text.strip().splitlines()[-1] if text.strip() else ''}")

if not PICTURES:
    print(f"\n{bad} bad")
    sys.exit(bad > 0)
clip = samples / "high.mp4"
code, text, got = run(clip, "4")
say(code == 0 and got == (samples / "high.mp4.seek.raw").read_bytes(), "high.mp4 from 4 s", f"{len(got)} bytes; {text.strip().splitlines()[-1]}")
for threads in (["2"], ["3"], ["4"], ["6"], ["2", "now"], ["4", "now"]):
    code, text, _ = run(samples / "hd.mp4", "0", "whole", *threads)
    late = re.search(r"picture .*packet (\d+)", text)
    frames, seconds = re.findall(r"end frames (\d+) .*seconds ([\d.]+)", text + "\nend frames 0 seconds 1")[0]
    say(code == 0 and frames == "300", f"1080p, threads {' '.join(threads)}", f"{int(frames) / float(seconds):.0f} pictures a second, the first with packet {late and late[1]}")
print(f"\n{bad} bad")
sys.exit(bad > 0)
