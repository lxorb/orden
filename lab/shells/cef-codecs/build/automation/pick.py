"""pick.py [version]: prints version=... and build=true|false for engine.yml.

Without a version it takes the newest stable one that CEF offers for all six targets.
"""
import json
import subprocess
import sys
import urllib.request

PLATFORMS = ("linux64", "linuxarm64", "windows64", "windowsarm64", "macosarm64", "macosx64")


def newest():
    with urllib.request.urlopen("https://cef-builds.spotifycdn.com/index.json", timeout=60) as answer:
        index = json.load(answer)
    every = [[v["cef_version"] for v in index[p]["versions"] if v["channel"] == "stable"] for p in PLATFORMS]
    return next(v for v in every[0] if all(v in others for others in every))


version = (sys.argv[1] if len(sys.argv) > 1 else "") or newest()
there = subprocess.run(["gh", "release", "view", version], capture_output=True).returncode == 0
print(f"version={version}\nbuild={'false' if there else 'true'}")
