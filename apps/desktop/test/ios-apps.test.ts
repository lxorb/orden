import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { ORDEN_APPS } from '../app-build'

interface Row {
  app: string
  id: string
  name: string
  scheme: string
}
interface Ios {
  iosApp: (app: string) => Row
  configOf: (app: string) => { identifier: string }
  wrong: (app: string, info: Record<string, unknown>, files: string[]) => string[]
  RELEASED_ICONS: string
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
      expect(ios.configOf(app), app).toEqual({ identifier: IDS[app] })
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
    expect(ios.wrong('notes', right, files)).toHaveLength(3)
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
  })
  test('put none of the new apps on a release until main says so, and no screenshot ever', () => {
    const naming = /- name: Name the downloads for humans\n([\s\S]*?)(?=\n {6}- )/.exec(workflow)?.[1] ?? ''
    expect(naming).toMatch(
      /\*-ios-simulator\.app\.zip\)\n\s+app=\$\{name%-ios-simulator\.app\.zip\}\n\s+\[ "\$ROLLING" = true \] \|\| continue\n\s+case " \$RELEASED_APPS " in \*" \$app "\*\) ;; \*\) continue ;; esac/,
    )
    expect(naming.indexOf('*-ios-simulator.app.zip)')).toBeLessThan(naming.indexOf('  *.app.zip)'))
    expect(naming).toMatch(/\*\.png\)\n\s+continue/)
  })
})
