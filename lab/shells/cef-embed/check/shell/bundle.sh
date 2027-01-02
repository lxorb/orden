#!/usr/bin/env bash
# bundle.sh <program> <folder of the framework> <app>: the macOS app with the helpers CEF looks for.
set -euo pipefail
program=$1 engine=$2 app=$3
name=$(basename "$app" .app)

# bundle <folder> <name> <identifier> <more of the Info.plist>
bundle() {
  mkdir -p "$1/Contents/MacOS"
  cp "$program" "$1/Contents/MacOS/$2"
  cat >"$1/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>$2</string>
<key>CFBundleIdentifier</key><string>$3</string>
<key>CFBundleName</key><string>$2</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>NSHighResolutionCapable</key><true/>
$4
</dict></plist>
PLIST
}

bundle "$app" "$name" engine.check "<key>NSPrincipalClass</key><string>ShellApplication</string>"
for kind in "" " (Alerts)" " (GPU)" " (Plugin)" " (Renderer)"; do
  bundle "$app/Contents/Frameworks/$name Helper$kind.app" "$name Helper$kind" engine.check.helper "<key>LSUIElement</key><true/>"
done
framework="$app/Contents/Frameworks/Chromium Embedded Framework.framework"
mkdir -p "$framework/Versions"
cp -R "$engine/Chromium Embedded Framework.framework" "$framework/Versions/A"
for part in "Chromium Embedded Framework" Libraries Resources; do ln -s "Versions/A/$part" "$framework/$part"; done
ln -s A "$framework/Versions/Current"

# Signed for this machine only, from the inside out.
codesign --force --sign - "$framework"
for helper in "$app/Contents/Frameworks/"*.app; do codesign --force --sign - "$helper"; done
codesign --force --sign - "$app"
