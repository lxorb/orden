#!/usr/bin/env bash
# play.sh: page/play.html in the Electron of electron.zip, with its own FFmpeg and with ours.
set -euo pipefail
mkdir own system
if [[ $RUNNER_OS == Windows ]]; then
  7z x -y -oown electron.zip > /dev/null
  cp -r own/. system
  cp built/ffmpeg.dll system/ffmpeg.dll
  program=electron.exe
else
  ditto -x -k electron.zip own
  ditto own system
  program=Electron.app/Contents/MacOS/Electron
  library="system/Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib"
  cp built/libffmpeg.dylib "$library"
  codesign --force --deep --sign - system/Electron.app
fi
for one in own system; do
  PAGE=play.html CASE=$one OUT=$PWD/out/$one "$one/$program" lab/shells/electron-system-codecs/main.cjs || echo "$one: exit $?"
done
