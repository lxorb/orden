import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { ORDEN_APPS, SCHEMES } from '../app-build'

interface Row {
  app: string
  id: string
  name: string
  scheme: string
}
interface Ios {
  iosApp: (app: string) => Row
  configOf: (app: string) => { identifier: string; bundle: { iOS: { infoPlist: string } } }
  wrong: (app: string, info: Record<string, unknown>, files: string[]) => string[]
  wrongPlist: (app: string, info: Record<string, unknown>) => string[]
  readPlist: (xml: string) => Record<string, unknown>
  linked: (app: string) => string[]
  builtApps: () => string[]
  SCHEMES: Record<string, string>
  RELEASED_ICONS: string
  SHARED_PLIST: string
  APP_PLIST: string
  ASKS: Record<string, Record<string, string>>
  FILES_SHOWN: string[]
  plistOf: (app: string) => string
}
interface Icons {
  IOS_ICONS: Record<string, number>
  iosIcon: (app: string, size: number) => Uint8Array
  APPS: Record<string, { ground: [string, string] | null }>
}
const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const TAURI = join(ROOT, 'apps', 'desktop', 'src-tauri')
const ios = (await import('../../../scripts/ios-app.mjs')) as unknown as Ios
const icons = (await import('../../../scripts/app-icons.mjs')) as unknown as Icons
const OWN = ORDEN_APPS.filter((app) => app === 'orden' || existsSync(join(TAURI, `tauri.${app}.conf.json`)))
const IDS: Record<string, string> = {
  orden: 'so.orden.Orden',
  notes: 'so.orden.Orden',
  todo: 'so.orden.todo',
  chat: 'so.orden.chat',
  track: 'so.orden.track',
}
const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'publish-mobile.yml'), 'utf8')
const job = workflow.slice(workflow.indexOf('\n  ios:\n'), workflow.indexOf('\n  publish:\n'))
const publishIos = workflow.slice(workflow.indexOf('\n  publish-ios:\n'))
function pixels(bytes: Uint8Array) {
  const png = Buffer.from(bytes)
  const size = png.readUInt32BE(16)
  const parts: Buffer[] = []
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at)
    if (png.toString('ascii', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length))
    at += length + 12
  }
  const raw = inflateSync(Buffer.concat(parts))
  const at = (x: number, y: number) => [...raw.subarray(y * (size * 3 + 1) + 1 + x * 3, y * (size * 3 + 1) + 4 + x * 3)]
  return { size, type: png[25], at }
}
describe('the iPhone apps (#2286)', () => {
  test('take their id, name and link scheme from the one table Android builds with', () => {
    expect(OWN.length).toBeGreaterThan(1)
    for (const app of OWN) {
      expect(ios.iosApp(app).id, app).toBe(IDS[app])
      expect(ios.configOf(app), app).toEqual({ identifier: IDS[app], bundle: { iOS: { infoPlist: ios.APP_PLIST } } })
      if (app === 'orden') continue
      const overlay = JSON.parse(readFileSync(join(TAURI, `tauri.${app}.conf.json`), 'utf8')) as { productName: string }
      expect(overlay.productName, app).toBe(ios.iosApp(app).name)
    }
    expect(() => ios.iosApp('note')).toThrow(/no app named note/)
  })
  test("leave only Orden Notes on the id today's installs have", () => {
    expect(OWN.filter((app) => app !== 'orden' && ios.iosApp(app).id === IDS.orden)).toEqual(['notes'])
  })
  test('are refused when the built app has another id, another name, another app’s links or no icon', () => {
    const files = ['AppIcon60x60@2x.png', 'Info.plist']
    const right = {
      CFBundleIdentifier: 'so.orden.track',
      CFBundleName: 'Orden Track',
      CFBundleURLTypes: [{ CFBundleURLSchemes: ['orden-track'] }],
      CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' } },
    }
    expect(ios.wrong('track', right, files)).toEqual([])
    expect(ios.wrong('track', { ...right, CFBundleIdentifier: 'so.orden.Orden' }, files)).toHaveLength(1)
    expect(ios.wrong('track', { ...right, CFBundleName: 'Orden' }, files)).toHaveLength(1)
    expect(
      ios.wrong('track', { ...right, CFBundleURLTypes: [{ CFBundleURLSchemes: ['orden-track', 'orden'] }] }, files),
    ).toHaveLength(1)
    expect(ios.wrong('track', { ...right, CFBundleURLTypes: undefined }, files)).toHaveLength(1)
    expect(ios.wrong('track', right, ['Info.plist'])).toHaveLength(1)
    expect(ios.wrong('notes', right, files)).toHaveLength(6)
    expect(ios.wrong('track', { ...right, NSMicrophoneUsageDescription: 'Orden uses the microphone' }, files)).toEqual([
      'it asks for NSMicrophoneUsageDescription, not nothing',
    ])
    expect(ios.wrong('track', { ...right, UIFileSharingEnabled: true }, files)).toEqual([
      'it sets UIFileSharingEnabled',
    ])
    expect(ios.wrong('track', { ...right, CFBundleDocumentTypes: [] }, files)).toHaveLength(1)
  })
  test('draw every icon the Xcode project asks for, the same names the whole Orden has', () => {
    expect(Object.keys(icons.IOS_ICONS).sort()).toEqual(readdirSync(ios.RELEASED_ICONS).sort())
    for (const [name, size] of Object.entries(icons.IOS_ICONS)) {
      const [, side, scale] = /^AppIcon-(?:([\d.]+)x[\d.]+@(\d)x|512@2x)(?:-1)?\.png$/.exec(name) ?? []
      expect(size, name).toBe(side ? Number(side) * Number(scale) : 1024)
    }
  })
  test('fill the whole square with the icon’s own ground and no alpha, so iOS rounds it and nothing shows through', () => {
    const corners = new Set<string>()
    for (const app of Object.keys(icons.APPS)) {
      const { size, type, at } = pixels(icons.iosIcon(app, 40))
      expect(size, app).toBe(40)
      expect(type, app).toBe(2)
      const corner = at(0, 0)
      expect(
        corner.every((value) => value > 150),
        app,
      ).toBe(true)
      const inked = Array.from({ length: size * size }, (_, i) => at(i % size, Math.floor(i / size))).some((one) =>
        one.every((value, k) => Math.abs(value - [0x1c, 0x22, 0x33][k]!) <= 2),
      )
      expect(inked, app).toBe(true)
      corners.add(corner.join())
    }
    expect(corners.size).toBe(Object.keys(icons.APPS).length)
  })
  test('are each built for the simulator nightly or by hand, checked as built and started, and never on a push', () => {
    expect(workflow).toMatch(/^on:\n {2}push:\n {4}tags: \['v\*'\]\n {2}workflow_dispatch:/m)
    expect(job).toContain('app: ${{ fromJson(needs.version.outputs.apps) }}')
    expect(job).toContain('IDENTIFIED=$(node scripts/ios-app.mjs "$APP")')
    expect(job).toContain('--config "src-tauri/tauri.$APP.conf.json" \\\n            --config "$IDENTIFIED"')
    expect(job).toContain('node scripts/ios-app.mjs "$APP" --check "$app"')
    expect(job).toContain('xcrun simctl launch --terminate-running-process "$device" "$id"')
    expect(job).not.toContain('icons/ios')
    const aside = job.indexOf(
      'mv apps/desktop/src-tauri/Info.plist apps/desktop/src-tauri/Info.ios.plist "$RUNNER_TEMP/"',
    )
    expect(aside).toBeGreaterThan(job.indexOf('IDENTIFIED=$(node scripts/ios-app.mjs "$APP")'))
    const builds = [...job.matchAll(/tauri ios build --target aarch64-sim \\\n([\s\S]*?)\n\n/g)]
    expect(builds).toHaveLength(2)
    for (const build of builds) {
      expect(build.index).toBeGreaterThan(aside)
      expect(build[1]).toContain('--config "$IDENTIFIED"')
    }
  })
  test('put none of the new apps on a release until main says so, and no screenshot ever', () => {
    const naming = /- name: Name the downloads for humans\n([\s\S]*?)(?=\n {6}- )/.exec(publishIos)?.[1] ?? ''
    expect(naming).toMatch(
      /\*-ios-simulator\.app\.zip\)\n\s+app=\$\{name%-ios-simulator\.app\.zip\}\n\s+case " \$RELEASED_APPS " in \*" \$app "\*\) ;; \*\) continue ;; esac/,
    )
    expect(naming.indexOf('*-ios-simulator.app.zip)')).toBeLessThan(naming.indexOf('  *.app.zip)'))
    expect(naming).toMatch(/\*\)\n\s+continue/)
    expect(publishIos).toContain("pattern: 'orden-*ios'")
    expect(publishIos).toContain("if: ${{ needs.version.outputs.rolling == 'true'")
  })
  test('ask the phone only for what each app uses, from one table, and the microphone just where Android keeps it', () => {
    expect(Object.keys(ios.ASKS).sort()).toEqual([...ORDEN_APPS].sort())
    const asks = (app: string) => Object.keys(ios.ASKS[app] ?? {}).sort()
    const ALL = [
      'NSCameraUsageDescription',
      'NSFaceIDUsageDescription',
      'NSMicrophoneUsageDescription',
      'NSPhotoLibraryAddUsageDescription',
      'NSSpeechRecognitionUsageDescription',
    ]
    expect(asks('orden')).toEqual(ALL)
    expect(asks('notes')).toEqual(ALL)
    expect(asks('chat')).toEqual(ALL.filter((key) => key !== 'NSFaceIDUsageDescription'))
    expect(asks('todo')).toEqual([])
    expect(asks('track')).toEqual([])
    expect([...ios.FILES_SHOWN].sort()).toEqual(['notes', 'orden'])
    const android = join(TAURI, 'gen', 'android', 'app', 'src')
    const main = readFileSync(join(android, 'main', 'AndroidManifest.xml'), 'utf8')
    for (const app of ORDEN_APPS) {
      const own = join(android, app, 'AndroidManifest.xml')
      const removed =
        existsSync(own) && readFileSync(own, 'utf8').includes('"android.permission.RECORD_AUDIO" tools:node="remove"')
      const keeps = main.includes('"android.permission.RECORD_AUDIO"') && !removed
      expect(asks(app).includes('NSMicrophoneUsageDescription'), app).toBe(keeps)
    }
  })
  test('say what for in the app’s own name, and give a build with no table the whole Orden’s list', () => {
    for (const app of OWN) {
      const plist = ios.plistOf(app)
      const said = [...plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\n\t<string>([^<]+)<\/string>/g)]
      expect(said.map((one) => one[1]).sort(), app).toEqual(Object.keys(ios.ASKS[app] ?? {}).sort())
      for (const [, , words] of said) expect(words?.startsWith(`${ios.iosApp(app).name} `), app).toBe(true)
      expect(plist.includes('<key>UIFileSharingEnabled</key>'), app).toBe(ios.FILES_SHOWN.includes(app))
      expect(plist, app).toContain('<key>UIApplicationSupportsMultipleScenes</key>')
    }
    expect(readFileSync(ios.SHARED_PLIST, 'utf8')).toBe(ios.plistOf('orden'))
    expect(ios.APP_PLIST.startsWith(join(TAURI, 'gen', 'apple'))).toBe(true)
  })
  test('declare their own link scheme in the plist they are built with, from SCHEMES, so a cached link plugin build script cannot drop it (lxorb/orden-issues#1877)', () => {
    expect(ios.SCHEMES).toEqual(SCHEMES)
    expect(ios.builtApps().sort()).toEqual([...OWN].sort())
    expect([...OWN].sort()).toEqual(['chat', 'notes', 'orden', 'todo', 'track'])
    for (const app of OWN) {
      const info = ios.readPlist(ios.plistOf(app))
      expect(info.CFBundleURLTypes, app).toEqual([
        { CFBundleURLName: SCHEMES[app], CFBundleURLSchemes: [SCHEMES[app]] },
      ])
      expect(ios.wrongPlist(app, info), app).toEqual([])
      const built = {
        ...info,
        CFBundleIdentifier: IDS[app],
        CFBundleName: ios.iosApp(app).name,
        CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' } },
      }
      expect(ios.wrong(app, built, ['AppIcon60x60@2x.png']), app).toEqual([])
      expect(ios.wrongPlist(app, { ...info, CFBundleURLTypes: undefined }), app).toEqual([
        `it opens no links, not ${SCHEMES[app]}://`,
      ])
      expect(ios.linked(app), app).toEqual([SCHEMES[app]])
    }
  })
  test('read back the plist they write, as plutil would', () => {
    expect(
      ios.readPlist(
        '<plist version="1.0">\n<dict>\n\t<key>A &amp; B</key>\n\t<string>x &lt; y</string>\n\t<key>On</key>\n\t<true/>\n\t<key>Off</key>\n\t<false/>\n\t<key>None</key>\n\t<array/>\n\t<key>N</key>\n\t<integer>3</integer>\n\t<key>Empty</key>\n\t<string></string>\n</dict>\n</plist>\n',
      ),
    ).toEqual({ 'A & B': 'x < y', On: true, Off: false, None: [], N: 3, Empty: '' })
  })
  test('are checked on every landing, on Linux, without a Mac', () => {
    const said = execFileSync('node', [join(ROOT, 'scripts', 'ios-app.mjs'), '--plists'], { encoding: 'utf8' })
    for (const app of OWN) expect(said, app).toContain(`${app}: ${SCHEMES[app]}://`)
    const landcheck = readFileSync(join(ROOT, '.github', 'workflows', 'landcheck.yml'), 'utf8')
    expect(landcheck).toContain('node scripts/ios-app.mjs --plists || f="$f ios-plists"')
  })
})
