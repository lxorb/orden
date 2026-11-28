import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

type Bar = [number, number, number, number]
interface Icons {
  T: number
  GAP: number
  R: number
  WIDE: number
  SAFE: number
  SCALE: number
  APPS: Record<string, { bars: Bar[]; ground: [string, string] | null }>
  densities: string[]
  placed: (bars: Bar[]) => Bar[]
  layers: (app: string, density: string) => Record<string, Uint8Array>
  resOf: (root: string, app: string) => string
  NOTICE: number
  LIVE: number
  SMALL: number
  NOTICES: Record<string, string>
  WIDGETS: string[]
  SHADE: Record<'light' | 'dark', number[]>
  small: (bars: Bar[]) => Bar[]
  notice: (app: string) => string
  colours: (app: string) => Record<'light' | 'dark', Record<string, string>>
  values: (held: Record<string, string>) => string
  contrast: (one: string, other: string) => number
  TILE: number
  TILES: string
  TILED: string[]
  tiles: () => Record<string, { ground: [string, string]; corner: number; bars: Bar[] }>
  tilesJson: () => string
}
const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const icons = (await import('../../../scripts/app-icons.mjs')) as unknown as Icons
const { T, GAP, WIDE, SAFE, APPS } = icons
const names = Object.keys(APPS)
const apart = (one: Bar, other: Bar) =>
  Math.max(one[0] - other[2], other[0] - one[2], one[1] - other[3], other[1] - one[3])
const mark = readFileSync(join(ROOT, 'scripts/mark.mjs'), 'utf8')
const said = (name: string) => Number(new RegExp(String.raw`const ${name} = (\d+)`).exec(mark)?.[1])
describe('the launcher icons of Orden Notes, Todo, Chat and Track (#2286)', () => {
  test('are drawn with the bar of Orden’s own mark: its thickness, its gap and its corner', () => {
    expect(names).toEqual(['notes', 'todo', 'chat', 'track'])
    expect([T, GAP, icons.R]).toEqual([said('T'), said('GAP'), said('R')])
    expect(WIDE).toBe(said('B') - said('A'))
  })
  test('have exactly four bars each, as wide together as the mark', () => {
    for (const name of names) {
      const bars = APPS[name]?.bars ?? []
      expect(bars, name).toHaveLength(4)
      expect(Math.max(...bars.map((bar) => bar[2])) - Math.min(...bars.map((bar) => bar[0])), name).toBe(WIDE)
      for (const bar of bars) expect(Math.min(bar[2] - bar[0], bar[3] - bar[1]), name).toBe(T)
    }
  })
  test('keep the mark’s gap wherever two bars meet, and never touch', () => {
    for (const name of names) {
      const bars = APPS[name]?.bars ?? []
      let meeting = 0
      for (const [at, one] of bars.entries()) {
        for (const other of bars.slice(at + 1)) {
          const between = apart(one, other)
          expect(between, name).toBeGreaterThan(0)
          if (between > T / 2) continue
          meeting++
          expect(between, name).toBe(GAP)
        }
      }
      expect(meeting, name).toBeGreaterThanOrEqual(2)
    }
  })
  test('stay inside the circle no launcher cuts into', () => {
    for (const name of names) {
      for (const [x0, y0, x1, y1] of icons.placed(APPS[name]?.bars ?? [])) {
        for (const [x, y] of [
          [x0, y0],
          [x1, y0],
          [x0, y1],
          [x1, y1],
        ] as const) {
          expect(Math.hypot(x - 512, y - 512), name).toBeLessThan(SAFE)
        }
      }
    }
  })
  test('are in the project as every layer and size Android asks for, and are what the script draws', () => {
    for (const name of names) {
      for (const density of icons.densities) {
        const dir = join(icons.resOf(ROOT, name), `mipmap-${density}`)
        expect(readdirSync(dir).sort(), `${name} ${density}`).toEqual([
          'ic_launcher.png',
          'ic_launcher_background.png',
          'ic_launcher_foreground.png',
          'ic_launcher_monochrome.png',
          'ic_launcher_round.png',
        ])
      }
      for (const [file, bytes] of Object.entries(icons.layers(name, 'mdpi'))) {
        const kept = readFileSync(join(icons.resOf(ROOT, name), 'mipmap-mdpi', file))
        expect(Buffer.from(bytes).equals(kept), `${name} ${file}`).toBe(true)
      }
    }
  })
  test('draw a bar equally thick on all four, Orden Notes included', () => {
    const thick = names.map((name) =>
      icons.placed(APPS[name]?.bars ?? []).map((bar) => Math.min(bar[2] - bar[0], bar[3] - bar[1]).toFixed(3)),
    )
    expect(new Set(thick.flat()).size).toBe(1)
    expect(Number(thick[0]?.[0])).toBeCloseTo(T * icons.SCALE, 3)
  })
  test('give Orden Notes the mark itself, bar for bar, only larger', () => {
    const [a, b] = [said('A'), said('B')]
    const m = b - T
    const own = [
      [a, a, m - GAP, a + T],
      [m, a, b, m - GAP],
      [a + T + GAP, m, b, b],
      [a, a + T + GAP, a + T, b],
    ].map((bar) => bar.map((value) => value - a))
    expect(APPS.notes?.bars).toEqual(own)
    expect(APPS.notes?.ground).toBeNull()
  })
  test('leave the whole Orden, which is released, on the icon it has', () => {
    const res = icons.resOf(ROOT, 'orden')
    const own = existsSync(res) ? readdirSync(res).filter((one) => one.startsWith('mipmap')) : []
    expect(own).toEqual([])
  })
})
const ANDROID = join(ROOT, 'apps/desktop/src-tauri/gen/android/app/src')
const hexOf = (colour: number[]) => `#${colour.map((v) => v.toString(16).padStart(2, '0')).join('')}`
describe('the notification icons, tiles and widgets of Orden Notes, Todo, Chat and Track (#2286)', () => {
  test('show every notification with the four bars of its own app, and the Track tile with the same', () => {
    const kotlin = readdirSync(join(ANDROID, 'main/java/so/orden/Orden'))
      .map((file) => readFileSync(join(ANDROID, 'main/java/so/orden/Orden', file), 'utf8'))
      .join('\n')
    const shown = new Set([...kotlin.matchAll(/setSmallIcon\(R\.drawable\.(\w+)\)/g)].map((one) => one[1]))
    expect([...shown].sort()).toEqual(Object.values(icons.NOTICES).sort())
    for (const [app, name] of Object.entries(icons.NOTICES)) {
      const kept = readFileSync(join(icons.resOf(ROOT, app), 'drawable', `${name}.xml`), 'utf8')
      expect(kept, app).toBe(icons.notice(app))
    }
    expect(readFileSync(join(ANDROID, 'track/AndroidManifest.xml'), 'utf8')).toContain(
      `android:icon="@drawable/${icons.NOTICES.track}"`,
    )
  })
  test('draw the bars in white on nothing, inside the status bar icon’s live area, as thick on each and as far apart as on the launcher', () => {
    const edge = (icons.NOTICE - icons.LIVE) / 2
    const thick = new Set<string>()
    for (const app of Object.keys(icons.NOTICES)) {
      const kept = icons.notice(app)
      expect(kept.match(/android:fillColor="([^"]+)"/g), app).toEqual(['android:fillColor="#FFFFFFFF"'])
      expect(kept, app).not.toContain('strokeColor')
      expect(kept.match(/M[\d.]+,[\d.]+/g), app).toHaveLength(4)
      const bars = icons.small(APPS[app]?.bars ?? [])
      for (const value of bars.flat()) {
        expect(value, app).toBeGreaterThanOrEqual(edge - 1e-9)
        expect(value, app).toBeLessThanOrEqual(icons.NOTICE - edge + 1e-9)
      }
      for (const bar of bars) thick.add(Math.min(bar[2] - bar[0], bar[3] - bar[1]).toFixed(6))
      for (const [at, one] of bars.entries()) {
        for (const other of bars.slice(at + 1)) {
          const between = apart(one, other)
          if (between < (T * icons.SMALL) / 2) expect(between / (T * icons.SMALL), app).toBeCloseTo(GAP / T, 6)
        }
      }
    }
    expect([...thick]).toEqual([(T * icons.SMALL).toFixed(6)])
  })
  test('tint each app’s notifications with a colour of its icon that reads at 4.5 to 1 on the shade, light and dark', () => {
    for (const app of names) {
      const { light, dark } = icons.colours(app)
      expect(icons.contrast(light.notify_accent ?? '', hexOf(icons.SHADE.light)), app).toBeGreaterThanOrEqual(4.5)
      expect(icons.contrast(dark.notify_accent ?? '', hexOf(icons.SHADE.dark)), app).toBeGreaterThanOrEqual(4.5)
      for (const [dir, held] of [
        ['values', light],
        ['values-night', dark],
      ] as const) {
        const kept = readFileSync(join(icons.resOf(ROOT, app), dir, 'colors.xml'), 'utf8')
        expect(kept, `${app} ${dir}`).toBe(icons.values(held))
      }
    }
  })
  test('give Notes, Todo and Track a widget on a pale ground of their icon, dark at night, its words at 4.5 to 1, and Chat none', () => {
    expect(icons.WIDGETS).toEqual(['notes', 'todo', 'track'])
    expect(Object.keys(icons.colours('chat').light)).toEqual(['notify_accent'])
    for (const app of icons.WIDGETS) {
      for (const held of Object.values(icons.colours(app))) {
        for (const words of [held.widget_text, held.widget_muted]) {
          for (const ground of [held.widget_from, held.widget_to]) {
            expect(icons.contrast(words ?? '', ground ?? ''), app).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
      const { light, dark } = icons.colours(app)
      expect(icons.contrast(light.widget_from ?? '', '#ffffff'), app).toBeLessThan(1.25)
      expect(icons.contrast(dark.widget_from ?? '', '#000000'), app).toBeLessThan(2)
    }
  })
  test('round every widget with the system’s corner and preview it as the widget itself', () => {
    const res = join(ANDROID, 'main/res')
    const page = readFileSync(join(res, 'drawable/widget_page.xml'), 'utf8')
    for (const one of ['@color/widget_from', '@color/widget_to', '@dimen/widget_radius']) expect(page).toContain(one)
    expect(readFileSync(join(res, 'values-v31/dimens.xml'), 'utf8')).toContain(
      '<dimen name="widget_radius">@android:dimen/system_app_widget_background_radius</dimen>',
    )
    const layouts = readdirSync(join(res, 'layout')).filter((one) => one.startsWith('widget_'))
    expect(layouts.length).toBeGreaterThanOrEqual(4)
    for (const layout of layouts) {
      const kept = readFileSync(join(res, 'layout', layout), 'utf8')
      const root = kept.slice(0, kept.indexOf('>', kept.indexOf('<LinearLayout')))
      expect(root, layout).toContain('android:id="@android:id/background"')
      expect(root, layout).toContain('android:background="@drawable/widget_page"')
      expect(root, layout).toContain('android:clipToOutline="true"')
    }
    const providers = readdirSync(join(res, 'xml')).filter((one) => one.startsWith('widget_'))
    expect(providers.length).toBeGreaterThanOrEqual(3)
    for (const provider of providers) {
      const kept = readFileSync(join(res, 'xml', provider), 'utf8')
      const initial = /android:initialLayout="([^"]+)"/.exec(kept)?.[1]
      expect(initial, provider).toBeTruthy()
      expect(/android:previewLayout="([^"]+)"/.exec(kept)?.[1], provider).toBe(initial)
    }
  })
})
describe('the first screen of Orden Todo, Chat and Track (#2286)', () => {
  test('heads the log in with the tile of the app’s own icon, as the script draws it, and Notes with the mark', () => {
    expect(icons.TILED).toEqual(names.filter((one) => one !== 'notes'))
    expect(readFileSync(join(ROOT, icons.TILES), 'utf8')).toBe(icons.tilesJson())
    for (const [app, tile] of Object.entries(icons.tiles())) {
      expect(tile.ground, app).toEqual(APPS[app]?.ground)
      const wide = Math.max(...tile.bars.map(([x, , w]) => x + w)) - Math.min(...tile.bars.map(([x]) => x))
      expect(wide / icons.TILE, app).toBeCloseTo((WIDE * icons.SCALE) / ((1024 * 72) / 108), 2)
      expect(Math.min(...tile.bars.map(([, , w, h]) => Math.min(w, h))) / tile.corner, app).toBeCloseTo(T / icons.R, 1)
    }
  })
  test('draws the bars in the ink of the mark, which reads at 7 to 1 on every ground of the tile', () => {
    const ink = /rect \{\s*fill: (#[0-9a-f]{6})/.exec(
      readFileSync(join(ROOT, 'apps/desktop/src/lib/sign-in/src/Mark.svelte'), 'utf8'),
    )?.[1]
    expect(ink).toBeTruthy()
    for (const [app, tile] of Object.entries(icons.tiles())) {
      for (const ground of tile.ground) expect(icons.contrast(ink ?? '', ground), app).toBeGreaterThanOrEqual(7)
    }
  })
})
