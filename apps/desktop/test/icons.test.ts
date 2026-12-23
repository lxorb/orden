import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { expect, test } from 'vitest'
import { windowsIcon } from '../../../scripts/mark.mjs'
import { woff2Only } from '../font-faces'
import { ROOT } from './files'

interface Icons {
  APPS: Record<string, unknown>
  densities: string[]
  layers: (app: string, density: string) => Record<string, Uint8Array>
  resOf: (root: string, app: string) => string
  NOTICES: Record<string, string>
  notice: (app: string) => string
  colours: (app: string) => Record<'light' | 'dark', Record<string, string>>
  values: (held: Record<string, string>) => string
  TILES: string
  tilesJson: () => string
  IOS_ICONS: Record<string, number>
}
const icons = (await import('../../../scripts/app-icons.mjs')) as unknown as Icons
const TAURI = join(ROOT, 'apps/desktop/src-tauri')
const ICONS = join(TAURI, 'icons')
const bytesOf = (...parts: string[]) => readFileSync(join(...parts))
const read = (...parts: string[]) => bytesOf(...parts).toString('utf8')

test.each(['tauri.conf.json', 'tauri.macos.conf.json'])('every icon %s bundles is there', (file) => {
  const { bundle } = JSON.parse(read(TAURI, file)) as { bundle: { icon: string[] } }
  expect(bundle.icon.filter((icon) => !existsSync(join(TAURI, icon)))).toEqual([])
})
test('the Mac icon with the dark look was compiled by scripts/mac-icon.sh from the source beside it', () => {
  const source = createHash('sha256')
  for (const file of ['icon.json', 'Assets/mark.svg', 'Assets/wash.svg'])
    source.update(bytesOf(ICONS, 'Orden.icon', file))
  expect(read(ICONS, 'Assets.car.source').trim()).toBe(source.digest('hex'))
})
test('the Windows icon is the one the script draws', () => {
  expect(bytesOf(ICONS, 'icon.ico').equals(windowsIcon())).toBe(true)
})
test('every type of file Orden opens on Windows has its own icon, and nothing else is drawn', () => {
  const opened = [...read(TAURI, 'installer.nsh').matchAll(/Classes\\\.(\w+)\\OpenWithProgids" "\w+" ""/g)]
  const drawn = readdirSync(join(ICONS, 'documents')).filter((file) => !file.endsWith('.svg'))
  expect(drawn.sort()).toEqual(opened.flatMap(([, type]) => [`${type}.icns`, `${type}.ico`]).sort())
})
test('the released Orden has every layer of its adaptive Android icon', () => {
  const res = join(TAURI, 'gen/android/app/src/main/res')
  for (const layer of ['foreground', 'background', 'monochrome']) {
    expect(read(res, 'mipmap-anydpi-v26/ic_launcher.xml')).toContain(`@mipmap/ic_launcher_${layer}`)
    for (const density of icons.densities)
      expect(existsSync(join(res, `mipmap-${density}/ic_launcher_${layer}.png`)), `${density} ${layer}`).toBe(true)
  }
})
test.each(Object.keys(icons.APPS))('the icons, notification and colours of %s are what the script draws', (app) => {
  const res = icons.resOf(ROOT, app)
  for (const density of icons.densities)
    expect(readdirSync(join(res, `mipmap-${density}`)).sort()).toEqual(Object.keys(icons.layers(app, 'mdpi')).sort())
  for (const [file, drawn] of Object.entries(icons.layers(app, 'mdpi')))
    expect(bytesOf(res, 'mipmap-mdpi', file).equals(Buffer.from(drawn)), file).toBe(true)
  const notice = icons.NOTICES[app]
  if (notice) expect(read(res, 'drawable', `${notice}.xml`)).toBe(icons.notice(app))
  expect(read(res, 'values/colors.xml')).toBe(icons.values(icons.colours(app).light))
  expect(read(res, 'values-night/colors.xml')).toBe(icons.values(icons.colours(app).dark))
})
test('the tiles on the first screen of each app are what the script draws, and iOS gets every size Xcode asks for', () => {
  expect(read(ROOT, icons.TILES)).toBe(icons.tilesJson())
  expect(Object.keys(icons.IOS_ICONS).sort()).toEqual(readdirSync(join(ICONS, 'ios')).sort())
})
test('every KaTeX face in the built apps keeps one woff2 that exists', () => {
  const sheet = createRequire(import.meta.url).resolve('katex/dist/katex.min.css')
  const faces = [...read(sheet).matchAll(/src:([^;}]+)/g)].map(([, src = '']) => woff2Only(src))
  expect(faces.length).toBeGreaterThan(10)
  for (const face of faces) {
    const [file = '', ...more] = [...face.matchAll(/url\(([^)]+)\)/g)].map((one) => one[1] ?? '')
    expect(more, face).toEqual([])
    expect(file.endsWith('.woff2') && existsSync(join(dirname(sheet), file)), face).toBe(true)
  }
})
