#!/usr/bin/env bash
# play-media.sh <folder>: the clips of page/play.html. Each picture shows its number in ten
# blocks, and each second begins with a tone of 20 ms. long.mp4 is an hour, its pictures in rounds of 12 s,
# and long.webm the same film as VP8 and Opus.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"; cd "$1"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
pictures() { echo "color=black:s=$1:r=30:d=12,format=yuv420p,geq=lum='16+219*mod(floor(N/pow(2,floor(X*10/W))),2)':cb=128:cr=128"; }
tones=(-f lavfi -i "aevalsrc=0.8*sin(2*PI*1000*t)*lt(mod(t\,1)\,0.02)|0.8*sin(2*PI*1000*t)*lt(mod(t\,1)\,0.02):s=48000:d=12")
x264=(-c:v libx264 -profile:v high -g 60 -keyint_min 60 -sc_threshold 0 -bf 3 -crf 20)
pieces=(-movflags +frag_keyframe+empty_moov+default_base_moof+negative_cts_offsets)

ff -f lavfi -i "$(pictures 320x180)" "${tones[@]}" "${x264[@]}" -c:a aac -b:a 128k -movflags +faststart count.mp4
ff -i count.mp4 -an -c copy "${pieces[@]}" low.mp4
ff -f lavfi -i "$(pictures 640x360)" -an "${x264[@]}" "${pieces[@]}" high.mp4
ff -i high.mp4 -c copy -movflags +faststart large.mp4
ff "${tones[@]}" -c:a aac -b:a 128k "${pieces[@]}" -frag_duration 2000000 sound.mp4
ff "${tones[@]}" -c:a aac -b:a 128k tones.m4a
ff -stream_loop 299 -i low.mp4 "${tones[@]/d=12/d=3600}" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 128k -movflags +faststart long.mp4
ff -i low.mp4 -c:v libvpx -b:v 300k -g 60 low.webm
ff -stream_loop 299 -i low.webm "${tones[@]/d=12/d=3600}" -map 0:v -map 1:a -c:v copy -c:a libopus -b:a 64k long.webm
python3 "$here/damage.py" count.mp4
ls -l
