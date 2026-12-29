#!/usr/bin/env bash
# look.sh <out>: on a Mac, starts the shell for 20 s and keeps its log, a picture of the screen and what its threads do.
set -uo pipefail
out=$1
here=$(cd "$(dirname "$0")/.." && pwd)
app="$here/build/Release/web-lab.app"
mkdir -p "$out"
codesign --verify --deep --verbose=2 "$app" >"$out/codesign.txt" 2>&1
LAB_CHECK=hold "$app/Contents/MacOS/web-lab" --enable-logging=stderr --v=1 >"$out/look.log" 2>&1 &
pid=$!
sleep 20
screencapture -x "$out/look.png"
sample "$pid" 2 -file "$out/look.txt" >/dev/null 2>&1
ps -ax -o pid,ppid,stat,args | grep -i "web-lab" | cut -c1-200 >"$out/processes.txt"
kill "$pid"
sleep 2
kill -9 "$pid" 2>/dev/null
exit 0
