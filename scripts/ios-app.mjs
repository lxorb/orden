import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ios } from './app-icons.mjs'
import { appTable } from './phone-apps.mjs'

const TAURI = join(fileURLToPath(new URL('..', import.meta.url)), 'apps', 'desktop', 'src-tauri')
const ICON_SET = join(TAURI, 'gen', 'apple', 'Assets.xcassets', 'AppIcon.appiconset')
export const RELEASED_ICONS = join(TAURI, 'icons', 'ios')
export const SHARED_PLIST = join(TAURI, 'Info.ios.plist')
export const APP_PLIST = join(TAURI, 'gen', 'apple', 'orden-app.plist')
const NOTED = {
  NSMicrophoneUsageDescription: 'uses the microphone while you record or dictate.',
  NSFaceIDUsageDescription: 'uses Face ID to open what you protected.',
  NSCameraUsageDescription: 'uses the camera when you take a photo into a note.',
  NSSpeechRecognitionUsageDescription: 'turns what you say into words in your note while you dictate.',
  NSPhotoLibraryAddUsageDescription: 'saves a picture from a note to your photos when you ask it to.',
}
export const ASKS = {
  orden: NOTED,
  notes: NOTED,
  todo: {},
  chat: {
    NSMicrophoneUsageDescription: 'uses the microphone while you record a voice message.',
    NSCameraUsageDescription: 'uses the camera when you take a picture to send.',
    NSSpeechRecognitionUsageDescription: 'turns a voice message into words when you ask it to.',
    NSPhotoLibraryAddUsageDescription: 'saves a picture from a chat to your photos when you ask it to.',
  },
  track: {},
}
export const FILES_SHOWN = ['orden', 'notes']
const FILE_KEYS = ['UIFileSharingEnabled', 'LSSupportsOpeningDocumentsInPlace']
function asked(app) {
  const asks = ASKS[app]
  if (!asks) throw new Error(`${app} has no row in ASKS saying what it asks the phone for`)
  return asks
}
export function plistOf(app) {
  const { name } = iosApp(app)
  const lines = Object.entries(asked(app)).flatMap(([key, words]) => [
    `\t<key>${key}</key>`,
    `\t<string>${name} ${words}</string>`,
  ])
  if (FILES_SHOWN.includes(app)) lines.push(...FILE_KEYS.flatMap((key) => [`\t<key>${key}</key>`, '\t<true/>']))
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...lines,
    '\t<key>UIApplicationSceneManifest</key>',
    '\t<dict>',
    '\t\t<key>UIApplicationSupportsMultipleScenes</key>',
    '\t\t<true/>',
    '\t</dict>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n')
}
export function iosApp(app) {
  const row = appTable().find((one) => one.app === app)
  if (!row)
    throw new Error(
      `no app named ${app}; there are ${appTable()
        .map((one) => one.app)
        .join(' ')}`,
    )
  if (app !== 'orden' && !existsSync(join(TAURI, `tauri.${app}.conf.json`))) {
    throw new Error(`${app} has no tauri.${app}.conf.json to build it with`)
  }
  return row
}
export const configOf = (app) => ({ identifier: iosApp(app).id, bundle: { iOS: { infoPlist: APP_PLIST } } })
function drawIcons(app) {
  const into = ICON_SET
  iosApp(app)
  if (!existsSync(into)) throw new Error(`${into} is missing; run tauri ios init first`)
  if (app === 'orden') {
    for (const name of readdirSync(RELEASED_ICONS)) copyFileSync(join(RELEASED_ICONS, name), join(into, name))
    return
  }
  for (const [name, bytes] of Object.entries(ios(app))) writeFileSync(join(into, name), bytes)
}
export function wrong(app, info, files) {
  const { id, name, scheme } = iosApp(app)
  const said = []
  if (info.CFBundleIdentifier !== id) said.push(`its id is ${info.CFBundleIdentifier}, not ${id}`)
  const shown = info.CFBundleDisplayName ?? info.CFBundleName
  if (shown !== name) said.push(`it is called ${shown}, not ${name}`)
  const schemes = (info.CFBundleURLTypes ?? []).flatMap((one) => one.CFBundleURLSchemes ?? [])
  if (schemes.join(' ') !== scheme) said.push(`it opens ${schemes.join(' ') || 'no links'}, not ${scheme}://`)
  if (info.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconName !== 'AppIcon') said.push('it names no AppIcon')
  if (!files.some((one) => /^AppIcon60x60@[23]x\.png$/.test(one))) said.push('it carries no home screen icon')
  const asks = Object.keys(asked(app)).sort()
  const carried = Object.keys(info)
    .filter((key) => /^NS\w+UsageDescription$/.test(key))
    .sort()
  if (carried.join() !== asks.join())
    said.push(`it asks for ${carried.join(', ') || 'nothing'}, not ${asks.join(', ') || 'nothing'}`)
  const opened = FILES_SHOWN.includes(app)
  for (const key of FILE_KEYS) {
    if (Boolean(info[key]) !== opened) said.push(`it ${opened ? 'does not set' : 'sets'} ${key}`)
  }
  if (info.CFBundleDocumentTypes) said.push('it claims document types, which only the Mac app opens')
  return said
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [app, mode, built] = process.argv.slice(2)
  if (!app || (mode && (mode !== '--check' || !built))) {
    console.error('usage: node scripts/ios-app.mjs <app> [--check <the built .app>]')
    process.exit(2)
  }
  if (mode === '--check') {
    const plist = execFileSync('plutil', ['-convert', 'json', '-o', '-', join(built, 'Info.plist')], {
      encoding: 'utf8',
    })
    const said = wrong(app, JSON.parse(plist), readdirSync(built))
    for (const one of said) console.error(`${app}: ${one}`)
    if (said.length) process.exit(1)
    console.log(`${app}: ${iosApp(app).id}, ${iosApp(app).name}, ${iosApp(app).scheme}:// and its own icon`)
  } else {
    drawIcons(app)
    writeFileSync(APP_PLIST, plistOf(app))
    console.log(JSON.stringify(configOf(app)))
  }
}
