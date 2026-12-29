#!/usr/bin/env bash
# Makes the clips that the page plays, in $1: ours alone, of plain colours and a tone.
set -euo pipefail
mkdir -p "$1"; cd "$1"
rgb=(-f lavfi -i "color=red:s=320x180:r=30:d=1" -f lavfi -i "color=lime:s=320x180:r=30:d=1" -f lavfi -i "color=blue:s=320x180:r=30:d=1")
join="[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]"
tone=(-f lavfi -i "sine=440:r=48000:d=3")
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
ff "${rgb[@]}" "${tone[@]}" -filter_complex "$join" -map "[v]" -map 3:a -c:v libx264 -profile:v high -level 1.3 -g 30 -c:a aac -b:a 96k -movflags +faststart clip.mp4
ff "${rgb[@]}" -filter_complex "$join" -map "[v]" -c:v libx264 -profile:v baseline -g 30 -an -movflags +faststart gif.mp4
ff -i clip.mp4 -c copy -movflags frag_keyframe+empty_moov+default_base_moof clip-frag.mp4
ff "${rgb[@]}" "${tone[@]}" -filter_complex "$join" -map "[v]" -map 3:a -c:v libvpx-vp9 -g 30 -c:a libopus clip.webm
ff "${tone[@]}" -c:a aac -b:a 96k tone.m4a
ff "${tone[@]}" -c:a libopus tone.opus
ffprobe -hide_banner -loglevel error -show_entries stream=codec_name,profile,level -of compact clip.mp4 gif.mp4 2>&1 || for f in *; do ffprobe -hide_banner -loglevel error -show_entries stream=codec_name,profile,level -of compact "$f"; done
ls -l
