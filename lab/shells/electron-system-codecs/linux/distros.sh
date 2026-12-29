#!/usr/bin/env bash
# distros.sh: plays in containers of other distributions with the folder "system" that build.sh made.
# Each has the FFmpeg of its own packages. Root in a container has no sandbox of Chromium.
set -u
debian='apt-get update -q && apt-get install -y -q ffmpeg xvfb xauth libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libgbm1 libasound2 libgtk-3-0'
fedora='dnf install -y -q ffmpeg-free xorg-x11-server-Xvfb xorg-x11-xauth nss atk at-spi2-atk cups-libs mesa-libgbm alsa-lib gtk3'
arch='pacman -Syu --noconfirm --needed ffmpeg xorg-server-xvfb xorg-xauth nss at-spi2-core libcups mesa alsa-lib gtk3'

play() {
  local name=$1 image=$2 install=$3
  docker run --rm --ipc=host -v "$PWD:/w" -w /w "$image" sh -c "
    ($install) >/tmp/install 2>&1 || tail -5 /tmp/install
    ls /usr/lib/*/libavcodec.so.* /usr/lib64/libavcodec.so.* /usr/lib/libavcodec.so.* 2>/dev/null
    CASE=$name OUT=/w/out/$name timeout 90 xvfb-run -a system/electron --no-sandbox lab/shells/electron-system-codecs/main.cjs 2>&1 | grep -v dbus | tail -5
  "
}

play debian12 debian:12 "$debian"
play debian13 debian:13 "$debian"
play fedora fedora:latest "$fedora"
play arch archlinux:latest "$arch"
