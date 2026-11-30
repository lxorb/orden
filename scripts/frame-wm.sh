#!/usr/bin/env bash
set -euo pipefail

wm=$1
shift
out=${OUT:-$PWD/frame}
mkdir -p "$out"
unset DISPLAY WAYLAND_DISPLAY GDK_BACKEND SWAYSOCK I3SOCK
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
chmod 700 "$XDG_RUNTIME_DIR"
held=()
stop() {
  for one in "${held[@]}"; do kill "$one" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap stop EXIT
managed() {
  for _ in $(seq 80); do
    xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 'window id' && return 0
    sleep 0.25
  done
  echo "::error::$wm did not start"
  cat "$out/$wm.log"
  exit 1
}
case $wm in
  openbox | i3)
    export DISPLAY=:93
    Xvfb "$DISPLAY" -screen 0 1600x1000x24 > "$out/xvfb-$wm.log" 2>&1 &
    held+=($!)
    for _ in $(seq 50); do xdpyinfo > /dev/null 2>&1 && break; sleep 0.1; done
    if [ "$wm" = i3 ]; then
      printf 'font pango:monospace 8\ndefault_border normal\n' > "$out/i3.conf"
      i3 -c "$out/i3.conf" > "$out/$wm.log" 2>&1 &
    else
      openbox > "$out/$wm.log" 2>&1 &
    fi
    held+=($!)
    managed
    ;;
  sway)
    export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
    printf 'xwayland force\ndefault_border normal\noutput HEADLESS-1 mode --custom 1600x1000@60Hz\n' > "$out/sway.conf"
    before=$(ls /tmp/.X11-unix 2>/dev/null || true)
    sway -c "$out/sway.conf" > "$out/$wm.log" 2>&1 &
    held+=($!)
    for _ in $(seq 100); do
      SWAYSOCK=$(ls "$XDG_RUNTIME_DIR"/sway-ipc.*.sock 2>/dev/null | head -1 || true)
      [ -n "$SWAYSOCK" ] && break
      sleep 0.1
    done
    [ -n "$SWAYSOCK" ] || { echo "::error::sway did not start"; cat "$out/$wm.log"; exit 1; }
    export SWAYSOCK
    for _ in $(seq 100); do
      for socket in $(ls /tmp/.X11-unix 2>/dev/null || true); do
        grep -qx "$socket" <<< "$before" || export DISPLAY=":${socket#X}"
      done
      [ -n "${DISPLAY:-}" ] && break
      sleep 0.1
    done
    [ -n "${DISPLAY:-}" ] || { echo "::error::sway started no Xwayland"; cat "$out/$wm.log"; exit 1; }
    ;;
  *)
    echo "frame-wm.sh: openbox, i3 or sway" >&2
    exit 2
    ;;
esac
echo "$wm on $DISPLAY"
"$@"
