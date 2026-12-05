import { spawnSync } from 'node:child_process'
import { chmod, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { configured, CORE, coreIn, IDENTIFIER, LAUNCHER, NAME, X11 } from './src/names.ts'

const here = import.meta.dirname
const TAURI = join(here, '..', 'desktop', 'src-tauri')
const VERSION =
  configured(process.env.TAURI_CONFIG, 'version') ??
  configured(await readFile(join(TAURI, 'tauri.conf.json'), 'utf8'), 'version') ??
  '0.0.0'
const core = process.argv[2]
if (!core) {
  console.error('usage: node pack.ts <core binary>')
  process.exit(2)
}
const mac = process.platform === 'darwin'
const linux = process.platform === 'linux'
const ASKED = ['NSMicrophoneUsageDescription', 'NSCameraUsageDescription']
const electron = dirname(createRequire(import.meta.url).resolve('electron/package.json'))
const out = join(here, 'dist', 'orden-electron')
const resources = mac ? join(out, 'Electron.app', 'Contents', 'Resources') : join(out, 'resources')
const app = join(resources, 'app')
await rm(out, { recursive: true, force: true })
await mkdir(dirname(out), { recursive: true })
await cp(join(electron, 'dist'), out, { recursive: true, verbatimSymlinks: true })
await rm(join(resources, 'default_app.asar'), { force: true })
await mkdir(app, { recursive: true })
for (const file of [
  'main.cjs',
  'preload.cjs',
  'page-preload.cjs',
  'agent-preload.cjs',
  'icon.png',
  'icon.ico',
  'tray.png',
])
  await cp(join(here, 'dist', file), join(app, file))
await writeFile(
  join(app, 'package.json'),
  JSON.stringify({ name: 'orden-electron', productName: NAME, version: '0.0.0', main: 'main.cjs' }),
)
const placed = join(...coreIn(resources, process.platform))
await mkdir(dirname(placed), { recursive: true })
await cp(core, placed)
await chmod(placed, 0o755)
if (linux) {
  await writeFile(
    join(out, LAUNCHER),
    ['#!/bin/sh', 'here=$(dirname "$(readlink -f "$0")")', `exec "$here/electron" ${X11} "$@"`, ''].join('\n'),
  )
  await chmod(join(out, LAUNCHER), 0o755)
}
if (mac) {
  const contents = dirname(dirname(placed))
  await mkdir(join(contents, 'Resources'), { recursive: true })
  await cp(join(TAURI, 'icons', 'icon.icns'), join(contents, 'Resources', 'icon.icns'))
  await writeFile(join(contents, 'Info.plist'), helperPlist())
  const signed = spawnSync('codesign', ['--force', '--sign', '-', dirname(contents)])
  if (signed.status !== 0) throw new Error(`codesign did not seal the core's bundle: ${signed.stderr.toString()}`)
  const tauri = await readFile(join(TAURI, 'Info.plist'), 'utf8')
  for (const key of ASKED) {
    const said = new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(tauri)?.[1]
    if (!said) throw new Error(`the Info.plist of the Tauri app says nothing for ${key}`)
    const done = spawnSync('plutil', [
      '-replace',
      key,
      '-string',
      said,
      join(out, 'Electron.app', 'Contents', 'Info.plist'),
    ])
    if (done.status !== 0) throw new Error(`plutil did not write ${key}: ${done.stderr.toString()}`)
  }
  const schemes = spawnSync('plutil', [
    '-replace',
    'CFBundleURLTypes',
    '-json',
    JSON.stringify([{ CFBundleURLName: IDENTIFIER, CFBundleURLSchemes: ['orden'] }]),
    join(out, 'Electron.app', 'Contents', 'Info.plist'),
  ])
  if (schemes.status !== 0) throw new Error(`plutil did not write the app's links: ${schemes.stderr.toString()}`)
}
function helperPlist(): string {
  const said: [string, string][] = [
    ['CFBundleIdentifier', `${IDENTIFIER}.core`],
    ['CFBundleName', NAME],
    ['CFBundleDisplayName', NAME],
    ['CFBundleExecutable', CORE],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleIconFile', 'icon'],
    ['CFBundleVersion', VERSION],
    ['CFBundleShortVersionString', VERSION],
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    ...said.map(([key, value]) => `<key>${key}</key><string>${value}</string>`),
    '<key>LSUIElement</key><true/>',
    '</dict></plist>',
    '',
  ].join('\n')
}
console.error(
  mac
    ? join(out, 'Electron.app', 'Contents', 'MacOS', 'Electron')
    : join(out, process.platform === 'win32' ? 'electron.exe' : LAUNCHER),
)
