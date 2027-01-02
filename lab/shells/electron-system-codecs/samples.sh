#!/usr/bin/env bash
# samples.sh <folder>: clips for probe.c, and beside each what FFmpeg's own decoder makes of it.
set -euo pipefail
mkdir -p "$1"; cd "$1"
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
picture() { # name, size, seconds, options...
  local name=$1 size=$2 seconds=$3; shift 3
  ff -f lavfi -i "testsrc2=s=$size:r=30:d=$seconds,format=yuv420p" -c:v libx264 -g 30 -an "$@" "$name"
}
bt709=(-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv)
picture high.mp4 640x360 5 -profile:v high -bf 3 "${bt709[@]}"
picture baseline.mp4 640x360 3 -profile:v baseline -colorspace smpte170m -color_primaries smpte170m -color_trc smpte170m -color_range pc
picture crop.mp4 426x238 3 -bf 2
picture wide-pixels.mp4 480x480 2 -vf setsar=4/3
picture hd.mp4 1920x1080 10 -preset fast -b:v 6M "${bt709[@]}"
picture small-part 320x180 2 -bf 2 -f mp4
picture large-part 1280x720 2 -bf 2 -f mp4
printf "file '%s'\\n" small-part large-part small-part > parts
ff -f concat -i parts -c copy -tag:v avc3 resize.mp4
ff -f lavfi -i "testsrc2=s=320x180:r=30:d=1,format=yuv420p10le" -c:v libx264 -profile:v high10 -an ten-bit.mp4

# A sweep and some noise, so that a stretch that is missing or moved shows. Without PNS, which
# has each decoder make up noise of its own.
lc=(-c:a aac -aac_pns 0)
sound() { echo "aevalsrc=$1:s=$2:d=4"; }
voice='0.3*sin(2*PI*(200+300*t)*t)+0.05*random(0)'
ff -f lavfi -i "$(sound "$voice|0.3*sin(2*PI*700*t)" 44100)" "${lc[@]}" -b:a 128k stereo.m4a
ff -f lavfi -i "$(sound "$voice" 48000)" "${lc[@]}" -b:a 96k mono.m4a
ff -f lavfi -i "$(sound "$voice|0.3*sin(2*PI*700*t)|0.2*sin(2*PI*900*t)|0.2*sin(2*PI*60*t)|0.2*sin(2*PI*1100*t)|0.2*sin(2*PI*1300*t)" 48000)" -ac 6 "${lc[@]}" -b:a 384k six.m4a
# No free encoder makes HE-AAC; these two are of FFmpeg's own tests.
curl -fsSL --retry 3 -o he.m4a https://fate-suite.ffmpeg.org/aac/al_sbr_cm_48_2.mp4
curl -fsSL --retry 3 -o he2.m4a https://fate-suite.ffmpeg.org/aac/al_sbr_ps_06_new.mp4

for clip in *.mp4; do
  [[ $clip != hd.mp4 && $clip != resize.mp4 ]] || continue
  ff -i "$clip" -fps_mode passthrough -autoscale 0 -f rawvideo "$clip.raw" || rm -f "$clip.raw"
done
for part in small large; do
  ff -i $part-part -fps_mode passthrough -f rawvideo $part.raw
done
cat small.raw large.raw small.raw > resize.mp4.raw
for clip in *.m4a; do
  ff -flags2 +skip_manual -i "$clip" -f f32le -c:a pcm_f32le "$clip.raw"
done
# After a seek: FFmpeg's picture of the last second alone, which starts at a key frame.
ff -ss 4 -i high.mp4 -fps_mode passthrough -f rawvideo high.mp4.seek.raw
rm -f ./*-part parts small.raw large.raw
ls -l
