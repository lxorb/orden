#!/usr/bin/env bash
set -euo pipefail
also=()
for one in ${ALSO:-}; do also+=(--also "$one"); done
run=("$CHECK_PYTHON" check/run.py --out "check/out/$NAME" --size "${SIZE:-0}" ${also[@]+"${also[@]}"})
read -ra command <<<"$COMMAND"

if [ "$(uname -s)" != Linux ]; then
  "${run[@]}" -- "${command[@]}"
elif [ "${WAYLAND:-false}" = true ]; then
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$(mktemp -d)}"
  chmod 700 "$XDG_RUNTIME_DIR" || true
  export LAB_WAYLAND=1
  xvfb-run -a -s '-screen 0 1400x900x24' dbus-run-session -- bash -c '
    openbox & sleep 1
    weston --backend=x11 --shell=kiosk --socket=lab --width=1060 --height=720 --idle-time=0 & sleep 3
    exec "$0" "$@"' "${run[@]}" -- env WAYLAND_DISPLAY=lab XDG_SESSION_TYPE=wayland "${command[@]}"
else
  xvfb-run -a -s '-screen 0 1400x900x24' dbus-run-session -- bash -c 'openbox & sleep 1; exec "$0" "$@"' "${run[@]}" -- "${command[@]}"
fi
