import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { distOf, entryOf, leftOut, ORDEN_APPS, ordenApp, SCHEMES } from '../app-build'
import left from '../left-out.json'
import { ROOT, svelte, walk } from './files'

interface Ios {
  iosApp: (app: string) => { id: string; name: string }
  configOf: (app: string) => { identifier: string }
  wrong: (app: string, info: Record<string, unknown>, files: string[]) => string[]
  readPlist: (xml: string) => Record<string, unknown>
  plistOf: (app: string) => string
  ASKS: Record<string, Record<string, string>>
  FILES_SHOWN: string[]
  SHARED_PLIST: string
}
const ios = (await import('../../../scripts/ios-app.mjs')) as unknown as Ios
const APP = join(import.meta.dirname, '..')
const TAURI = join(APP, 'src-tauri')
const ANDROID = join(TAURI, 'gen/android/app')
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8')
interface Overlay {
  productName: string
  build: { frontendDist: string; beforeBuildCommand: string }
  plugins: { 'deep-link'?: { mobile: { scheme: string[]; appLink?: boolean }[] } }
  app: { security: { capabilities: (string | { platforms: string[]; windows: string[]; permissions: string[] })[] } }
}
const overlay = (app: string) => JSON.parse(read(TAURI, `tauri.${app}.conf.json`)) as Overlay
const androidOf = (app: string) => read(ANDROID, 'src', app, 'AndroidManifest.xml')
const scripts = (JSON.parse(read(APP, 'package.json')) as { scripts: Record<string, string> }).scripts
const PHONE = ORDEN_APPS.filter((app) => app !== 'orden')
const OWN_PAGE = PHONE.filter((app) => entryOf(app) !== 'index.html')
const IDS: Record<string, string> = {
  orden: 'so.orden.Orden',
  notes: 'so.orden.Orden',
  todo: 'so.orden.todo',
  chat: 'so.orden.chat',
  track: 'so.orden.track',
}

test('a build names one of the apps, and any other name is refused', () => {
  expect(Object.keys(IDS)).toEqual([...ORDEN_APPS])
  expect(ordenApp('')).toBe('orden')
  expect(() => ordenApp('note')).toThrow(/ORDEN_APP=note/)
})
test.each(ORDEN_APPS)('%s has its own id, name and link scheme on Android and on the iPhone', (app) => {
  const row = new RegExp(`"${app}" to Triple\\("([^"]+)", "([^"]+)", "([^"]+)"\\)`).exec(
    read(ANDROID, 'build.gradle.kts'),
  )
  expect(row?.slice(1)).toEqual([IDS[app], ios.iosApp(app).name, SCHEMES[app]])
  expect(ios.configOf(app).identifier).toBe(IDS[app])
  expect(ios.readPlist(ios.plistOf(app)).CFBundleURLTypes).toEqual([
    { CFBundleURLName: SCHEMES[app], CFBundleURLSchemes: [SCHEMES[app]] },
  ])
})
test.each(PHONE)('%s has a page, an overlay, a build script and a list of what it leaves out, which agree', (app) => {
  const { build, productName, plugins } = overlay(app)
  expect(existsSync(join(APP, entryOf(app)))).toBe(true)
  expect(leftOut(app).length).toBeGreaterThan(0)
  expect(productName).toBe(ios.iosApp(app).name)
  expect(build.frontendDist).toBe(`../${distOf(app)}`)
  expect(scripts[/pnpm (\S+)/.exec(build.beforeBuildCommand)?.[1] ?? '']).toContain(`ORDEN_APP=${app} `)
  if (SCHEMES[app] !== 'orden')
    expect(plugins['deep-link']?.mobile).toEqual([{ scheme: [SCHEMES[app]], appLink: false }])
})
test('what each app leaves out are modules there are', () => {
  const modules = [...readdirSync(join(APP, 'src/lib')), ...readdirSync(join(ROOT, 'packages'))]
  expect(Object.keys(left).sort()).toEqual([...PHONE].sort())
  expect(PHONE.flatMap(leftOut).filter((name) => !modules.includes(name))).toEqual([])
})
test('each Android app removes from the main manifest only what is there, and the parts it has no use for', () => {
  const main = androidOf('main')
  const bare = (text: string) => text.replace(/\s+/g, ' ').trim()
  const removed = (app: string) =>
    [...androidOf(app).matchAll(/android:name="([\w.]+)" tools:node="remove"/g)].map((one) => one[1] ?? '')
  for (const app of PHONE) {
    for (const name of removed(app)) expect(main, app).toContain(name.replace('so.orden.Orden', ''))
    for (const [, filter = ''] of androidOf(app).matchAll(
      /<intent-filter tools:node="remove">([\s\S]*?)<\/intent-filter>/g,
    ))
      expect(bare(main), app).toContain(bare(filter))
  }
  const NOTES = ['NewNoteTile', 'NotesWidget', 'RecordTile', 'SearchTile']
  const TODOS = ['ReminderReceiver', 'TodayWidget']
  const SOUND = ['MODIFY_AUDIO_SETTINGS', 'RECORD_AUDIO']
  const ALARMS = ['RECEIVE_BOOT_COMPLETED', 'SCHEDULE_EXACT_ALARM']
  const names = (app: string) =>
    removed(app)
      .map((one) => one.split('.').at(-1))
      .sort()
  expect(names('notes')).toEqual(expect.arrayContaining(TODOS))
  expect(names('todo')).toEqual([...NOTES, ...SOUND].sort())
  expect(names('chat')).toEqual([...NOTES, ...TODOS, ...ALARMS].sort())
  expect(names('track')).toEqual([...NOTES, ...TODOS, ...SOUND, ...ALARMS].sort())
})
test.each(OWN_PAGE)(
  '%s, which has a page of its own, draws the menus, prompts and Undo its parts ask for and follows the look of the account',
  (app) => {
    const entry = read(APP, /<script type="module" src="\/([^"]+)"/.exec(read(APP, entryOf(app)))?.[1] ?? '')
    expect(entry).toMatch(/^theme\.init\(\)\nvoid followAccountLook\(\)$/m)
    const root = /from '\.\/lib\/([a-z-]+-app)\/src\/api'/.exec(entry)?.[1] ?? ''
    const drawn = walk(join(APP, 'src/lib', root, 'src'), svelte)
      .map((path) => read(path))
      .join('\n')
    for (const host of ['SheetMenu', 'SheetPrompt', 'OwnUndo']) expect(drawn).toMatch(new RegExp(`<${host}\\s*/>`))
  },
)

describe('an iPhone app', () => {
  test('is refused when built with another id, name, links, icon or question to the phone', () => {
    const files = ['AppIcon60x60@2x.png']
    const right = {
      ...ios.readPlist(ios.plistOf('track')),
      CFBundleIdentifier: 'so.orden.track',
      CFBundleName: 'Orden Track',
      CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' } },
    }
    expect(ios.wrong('track', right, files)).toEqual([])
    expect(ios.wrong('track', right, [])).toHaveLength(1)
    for (const broken of [
      { CFBundleIdentifier: 'so.orden.Orden' },
      { CFBundleName: 'Orden' },
      { CFBundleURLTypes: [{ CFBundleURLSchemes: ['orden-track', 'orden'] }] },
      { NSMicrophoneUsageDescription: 'Orden uses the microphone' },
      { UIFileSharingEnabled: true },
    ])
      expect(ios.wrong('track', { ...right, ...broken }, files), JSON.stringify(broken)).not.toEqual([])
  })
  test.each(ORDEN_APPS)(
    '%s asks for what it uses in its own name, and the microphone just where Android keeps it',
    (app) => {
      const asks = Object.entries(ios.readPlist(ios.plistOf(app))).filter(([key]) =>
        /^NS\w+UsageDescription$/.test(key),
      )
      const { name } = ios.iosApp(app)
      expect(asks).toEqual(Object.entries(ios.ASKS[app] ?? {}).map(([key, words]) => [key, `${name} ${words}`]))
      const kept = app === 'orden' || !androidOf(app).includes('"android.permission.RECORD_AUDIO" tools:node="remove"')
      expect(asks.some(([key]) => key === 'NSMicrophoneUsageDescription')).toBe(kept)
      expect(ios.plistOf(app).includes('<key>UIFileSharingEnabled</key>')).toBe(['orden', 'notes'].includes(app))
    },
  )
  test('is built from the plist in the project, and the check every landing runs passes', () => {
    expect(read(ios.SHARED_PLIST)).toBe(ios.plistOf('orden'))
    execFileSync('node', [join(ROOT, 'scripts/ios-app.mjs'), '--plists'])
  })
})

describe('the iPhone reminders plugin', () => {
  const REMINDERS_PLUGIN = 'orden-phone-reminders'
  const PAGE_CALLS = ['schedule', 'taken']
  test('is granted by Orden Todo alone, for what its page calls and nothing more', () => {
    const others = [
      ...readdirSync(TAURI).filter((name) => /^tauri\..*conf\.json$/.test(name) && name !== 'tauri.todo.conf.json'),
      ...readdirSync(join(TAURI, 'capabilities')).map((name) => `capabilities/${name}`),
    ]
    expect(others.filter((name) => read(TAURI, name).includes(REMINDERS_PLUGIN))).toEqual([])
    const [own, ...more] = overlay('todo').app.security.capabilities.filter((one) => typeof one !== 'string')
    expect(more).toEqual([])
    expect(own).toMatchObject({
      platforms: ['iOS'],
      windows: ['main'],
      permissions: PAGE_CALLS.map((one) => `${REMINDERS_PLUGIN}:allow-${one}`),
    })
  })
  test('leaves Orden Todo every capability the other apps get, and builds each command as a Swift method', () => {
    const files = readdirSync(join(TAURI, 'capabilities')).map(
      (name) => (JSON.parse(read(TAURI, 'capabilities', name)) as { identifier: string }).identifier,
    )
    expect(
      overlay('todo')
        .app.security.capabilities.filter((one) => typeof one === 'string')
        .sort(),
    ).toEqual(files.sort())
    const crate = join(TAURI, 'crates/phone-reminders')
    const swift = read(crate, 'ios/Sources/orden-phone-reminders/RemindersPlugin.swift')
    for (const one of PAGE_CALLS) {
      expect(read(crate, 'src/commands.rs')).toContain(`"${one}"`)
      expect(swift).toContain(`@objc public func ${one}(_ invoke: Invoke)`)
    }
  })
})
