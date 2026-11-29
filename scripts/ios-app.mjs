import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ios } from './app-icons.mjs'
import { appTable } from './phone-apps.mjs'

const TAURI = join(fileURLToPath(new URL('..', import.meta.url)), 'apps', 'desktop', 'src-tauri')
const ICON_SET = join(TAURI, 'gen', 'apple', 'Assets.xcassets', 'AppIcon.appiconset')
export const RELEASED_ICONS = join(TAURI, 'icons', 'ios')
export const SHARED_PLIST = join(TAURI, 'Info.ios.plist')
export const APP_PLIST = join(TAURI, 'gen', 'apple', 'orden-app.plist')
export const SCHEMES = JSON.parse(readFileSync(join(TAURI, '..', 'schemes.json'), 'utf8'))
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
  const scheme = SCHEMES[app]
  lines.push(
    '\t<key>CFBundleURLTypes</key>',
    '\t<array>',
    '\t\t<dict>',
    '\t\t\t<key>CFBundleURLName</key>',
    `\t\t\t<string>${scheme}</string>`,
    '\t\t\t<key>CFBundleURLSchemes</key>',
    '\t\t\t<array>',
    `\t\t\t\t<string>${scheme}</string>`,
    '\t\t\t</array>',
    '\t\t</dict>',
    '\t</array>',
  )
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
  if (!SCHEMES[app]) throw new Error(`${app} has no link scheme in apps/desktop/schemes.json`)
  return { ...row, scheme: SCHEMES[app] }
}
export function readPlist(xml) {
  const parts = [...xml.matchAll(/<(\/?)(dict|array|key|string|integer|true|false)(\/?)>([^<]*)/g)]
  let at = 0
  const text = (raw) =>
    raw.replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[name])
  const value = () => {
    const [, , tag, shut, raw] = parts[at++]
    if (tag === 'true' || tag === 'false') return tag === 'true'
    if (tag === 'string' || tag === 'key' || tag === 'integer') {
      at++
      return tag === 'integer' ? Number(raw) : text(raw)
    }
    const into = tag === 'dict' ? {} : []
    if (shut) return into
    while (parts[at][1] !== '/') {
      if (Array.isArray(into)) into.push(value())
      else into[value()] = value()
    }
    at++
    return into
  }
  return value()
}
export function linked(app) {
  const read = (name) => JSON.parse(readFileSync(join(TAURI, name), 'utf8'))
  const own = app === 'orden' ? {} : read(`tauri.${app}.conf.json`)
  const links = own.plugins?.['deep-link']?.mobile ?? read('tauri.conf.json').plugins['deep-link'].mobile
  return links.filter((one) => !one.appLink).flatMap((one) => one.scheme)
}
export const builtApps = () =>
  appTable()
    .map((one) => one.app)
    .filter((app) => app === 'orden' || existsSync(join(TAURI, `tauri.${app}.conf.json`)))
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
  const { id, name } = iosApp(app)
  const said = []
  if (info.CFBundleIdentifier !== id) said.push(`its id is ${info.CFBundleIdentifier}, not ${id}`)
  const shown = info.CFBundleDisplayName ?? info.CFBundleName
  if (shown !== name) said.push(`it is called ${shown}, not ${name}`)
  if (info.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconName !== 'AppIcon') said.push('it names no AppIcon')
  if (!files.some((one) => /^AppIcon60x60@[23]x\.png$/.test(one))) said.push('it carries no home screen icon')
  return [...said, ...wrongPlist(app, info)]
}
export function wrongPlist(app, info) {
  const { scheme } = iosApp(app)
  const said = []
  const schemes = (info.CFBundleURLTypes ?? []).flatMap((one) => one.CFBundleURLSchemes ?? [])
  if (schemes.join(' ') !== scheme) said.push(`it opens ${schemes.join(' ') || 'no links'}, not ${scheme}://`)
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
  if (app === '--plists' && !mode) {
    const said = builtApps().flatMap((one) => {
      const links = linked(one)
      return [
        ...wrongPlist(one, readPlist(plistOf(one))),
        ...(links.join(' ') === SCHEMES[one]
          ? []
          : [`the link plugin registers ${links.join(' ') || 'nothing'}, not ${SCHEMES[one]}://`]),
      ].map((what) => `${one}: ${what}`)
    })
    if (readFileSync(SHARED_PLIST, 'utf8') !== plistOf('orden'))
      said.push('Info.ios.plist is not the plist the whole Orden is built with')
    for (const one of said) console.error(one)
    if (said.length) process.exit(1)
    for (const one of builtApps())
      console.log(`${one}: ${SCHEMES[one]}:// and asks for ${Object.keys(asked(one)).length}`)
    process.exit(0)
  }
  if (!app || app.startsWith('--') || (mode && (mode !== '--check' || !built))) {
    console.error('usage: node scripts/ios-app.mjs (--plists | <app> [--check <the built .app>])')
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
