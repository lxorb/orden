import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLUSH, GRID, INK, SKY, inSquircle, png, wash } from './mark.mjs'

export const T = 136
export const GAP = 22
export const R = 34
export const WIDE = 528
const ROWS_APART = 78
const STEP = T + GAP
const SEEN = (GRID * 72) / 108
export const SAFE = (GRID * 33) / 108
export const SCALE = (0.6 * SEEN) / WIDE
export const APPS = {
  notes: {
    bars: [
      [0, 0, WIDE - STEP, T],
      [WIDE - T, 0, WIDE, WIDE - STEP],
      [STEP, WIDE - T, WIDE, WIDE],
      [0, STEP, T, WIDE],
    ],
    ground: null,
  },
  todo: {
    bars: [
      [0, 0, 334, T],
      [334 + GAP, 0, WIDE, T],
      [0, T + ROWS_APART, 172, 2 * T + ROWS_APART],
      [172 + GAP, T + ROWS_APART, WIDE, 2 * T + ROWS_APART],
    ],
    ground: ['#fbf9bc', '#fabaa8'],
  },
  chat: {
    bars: [
      [0, 0, WIDE - STEP, T],
      [WIDE - T, 0, WIDE, 2 * T],
      [STEP, 2 * T + GAP, WIDE, 3 * T + GAP],
      [0, STEP, T, STEP + 424],
    ],
    ground: ['#c9efbe', '#b8c5fa'],
  },
  track: {
    bars: [
      [0, 0, T, 2 * T + GAP],
      [STEP, 0, WIDE, T],
      [STEP, STEP, WIDE - T, STEP + T],
      [0, 2 * STEP, WIDE - 2 * T, 2 * STEP + T],
    ],
    ground: ['#fdd9c4', '#e1b1ed'],
  },
}
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
function centre(bars) {
  const right = bars.reduce((most, bar) => Math.max(most, bar[2]), 0)
  const bottom = bars.reduce((most, bar) => Math.max(most, bar[3]), 0)
  let area = 0
  let wx = 0
  let wy = 0
  for (const [x0, y0, x1, y1] of bars) {
    const one = (x1 - x0) * (y1 - y0)
    area += one
    wx += ((x0 + x1) / 2) * one
    wy += ((y0 + y1) / 2) * one
  }
  return [right / 2 + (wx / area - right / 2) / 4, bottom / 2 + (wy / area - bottom / 2) / 4]
}
function centred(bars, middle, scale) {
  const [cx, cy] = centre(bars)
  return bars.map(([x0, y0, x1, y1]) => [
    middle + (x0 - cx) * scale,
    middle + (y0 - cy) * scale,
    middle + (x1 - cx) * scale,
    middle + (y1 - cy) * scale,
  ])
}
export const placed = (bars) => centred(bars, GRID / 2, SCALE)
function onBar(x, y, [x0, y0, x1, y1]) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const r = R * SCALE
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}
function painter(app) {
  const bars = placed(APPS[app].bars)
  const ends = APPS[app].ground
  const edge = (GRID - SEEN) / 2
  const blend = (x, y) => {
    const [from, to] = ends.map(rgb)
    const along = Math.min(Math.max(((x - edge) / SEEN + (y - edge) / SEEN) / 2, 0), 1)
    return from.map((value, at) => value + (to[at] - value) * along)
  }
  const ground = ends ? blend : (x, y) => wash(x, y, SEEN)
  const inked = (x, y) => bars.some((bar) => onBar(x, y, bar))
  return { ground, inked }
}
export function layers(app, density) {
  const { ground, inked } = painter(app)
  const layer = Math.round(108 * DENSITIES[density])
  const old = Math.round(48 * DENSITIES[density])
  const within = (shape, size) => (x, y) => {
    if (!shape(x, y, size)) return null
    const sx = GRID / 2 + ((x - GRID / 2) * SEEN) / size
    const sy = GRID / 2 + ((y - GRID / 2) * SEEN) / size
    return inked(sx, sy) ? INK : ground(sx, sy)
  }
  const disc = (x, y, size) => Math.hypot(x - GRID / 2, y - GRID / 2) <= size / 2
  return {
    'ic_launcher_background.png': png(layer, ground),
    'ic_launcher_foreground.png': png(layer, (x, y) => (inked(x, y) ? INK : null)),
    'ic_launcher_monochrome.png': png(layer, (x, y) => (inked(x, y) ? [255, 255, 255] : null)),
    'ic_launcher.png': png(old, within(inSquircle, GRID * 0.84)),
    'ic_launcher_round.png': png(old, within(disc, GRID * 0.92)),
  }
}
export const IOS_ICONS = {
  'AppIcon-20x20@1x.png': 20,
  'AppIcon-20x20@2x.png': 40,
  'AppIcon-20x20@2x-1.png': 40,
  'AppIcon-20x20@3x.png': 60,
  'AppIcon-29x29@1x.png': 29,
  'AppIcon-29x29@2x.png': 58,
  'AppIcon-29x29@2x-1.png': 58,
  'AppIcon-29x29@3x.png': 87,
  'AppIcon-40x40@1x.png': 40,
  'AppIcon-40x40@2x.png': 80,
  'AppIcon-40x40@2x-1.png': 80,
  'AppIcon-40x40@3x.png': 120,
  'AppIcon-60x60@2x.png': 120,
  'AppIcon-60x60@3x.png': 180,
  'AppIcon-76x76@1x.png': 76,
  'AppIcon-76x76@2x.png': 152,
  'AppIcon-83.5x83.5@2x.png': 167,
  'AppIcon-512@2x.png': 1024,
}
export function iosIcon(app, size) {
  const { ground, inked } = painter(app)
  const full = (x, y) => {
    const sx = GRID / 2 + ((x - GRID / 2) * SEEN) / GRID
    const sy = GRID / 2 + ((y - GRID / 2) * SEEN) / GRID
    return inked(sx, sy) ? INK : ground(sx, sy)
  }
  return png(size, full, { opaque: true })
}
export function ios(app) {
  const drawn = new Map()
  return Object.fromEntries(
    Object.entries(IOS_ICONS).map(([name, size]) => {
      if (!drawn.has(size)) drawn.set(size, iosIcon(app, size))
      return [name, drawn.get(size)]
    }),
  )
}
export const TILE = 256
export const TILES = 'apps/desktop/src/lib/sign-in/src/tiles.json'
export const TILED = ['todo', 'chat', 'track']
const tiled = (value) => Number(((value * TILE) / SEEN).toFixed(2))
export function tiles() {
  const edge = (GRID - SEEN) / 2
  return Object.fromEntries(
    TILED.map((app) => [
      app,
      {
        ground: APPS[app].ground,
        corner: tiled(R * SCALE),
        bars: placed(APPS[app].bars).map(([x0, y0, x1, y1]) => [
          tiled(x0 - edge),
          tiled(y0 - edge),
          tiled(x1 - x0),
          tiled(y1 - y0),
        ]),
      },
    ]),
  )
}
export function tilesJson() {
  const one = ([app, { ground, corner, bars }]) =>
    [
      `  "${app}": {`,
      `    "ground": [${ground.map((colour) => `"${colour}"`).join(', ')}],`,
      `    "corner": ${corner},`,
      `    "bars": [`,
      bars.map((bar) => `      [${bar.join(', ')}]`).join(',\n'),
      `    ]`,
      `  }`,
    ].join('\n')
  return `{\n${Object.entries(tiles()).map(one).join(',\n')}\n}\n`
}
export const NOTICE = 24
export const LIVE = 20
export const NOTICES = { todo: 'ic_reminder', chat: 'ic_chat', track: 'ic_track' }
export const WIDGETS = ['notes', 'todo', 'track']
const reach = Object.values(APPS)
  .flatMap(({ bars }) => {
    const [cx, cy] = centre(bars)
    return bars.flatMap(([x0, y0, x1, y1]) => [cx - x0, x1 - cx, cy - y0, y1 - cy])
  })
  .reduce((most, one) => Math.max(most, one), 0)
export const SMALL = LIVE / 2 / reach
export const small = (bars) => centred(bars, NOTICE / 2, SMALL)
const n = (value) => String(Number(value.toFixed(3)))
function outline([x0, y0, x1, y1]) {
  const r = R * SMALL
  const arc = (x, y) => `A${n(r)},${n(r)} 0 0 1 ${n(x)},${n(y)}`
  return [
    `M${n(x0 + r)},${n(y0)}`,
    `H${n(x1 - r)}`,
    arc(x1, y0 + r),
    `V${n(y1 - r)}`,
    arc(x1 - r, y1),
    `H${n(x0 + r)}`,
    arc(x0, y1 - r),
    `V${n(y0 + r)}`,
    arc(x0 + r, y0),
    'Z',
  ].join(' ')
}
export function notice(app) {
  const path = small(APPS[app].bars).map(outline).join(' ')
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${NOTICE}dp"
    android:height="${NOTICE}dp"
    android:viewportWidth="${NOTICE}"
    android:viewportHeight="${NOTICE}">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="${path}" />
</vector>
`
}
const hex = (colour) =>
  `#${colour
    .map((v) => Math.round(v).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
const blend = (p, q, t) => p.map((v, at) => v + (q[at] - v) * t)
const WHITE = [255, 255, 255]
const NIGHT = [0x12, 0x14, 0x19]
export const SHADE = { light: [255, 255, 255], dark: [0x21, 0x23, 0x27] }
function lightness(colour) {
  const [r, g, b] = colour.map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(one, other) {
  const [a, b] = [lightness(rgb(one)), lightness(rgb(other))].sort((p, q) => q - p)
  return (a + 0.05) / (b + 0.05)
}
const ENDS = { notes: [SKY, BLUSH] }
const ends = (app) => ENDS[app] ?? APPS[app].ground.map(rgb)
const OWN = { notes: 0, todo: 1, chat: 0, track: 1 }
function hsl([r, g, b]) {
  const [p, q, w] = [r / 255, g / 255, b / 255]
  const most = Math.max(p, q, w)
  const least = Math.min(p, q, w)
  const l = (most + least) / 2
  const d = most - least
  if (!d) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = most === p ? ((q - w) / d + 6) % 6 : most === q ? (w - p) / d + 2 : (p - q) / d + 4
  return [h * 60, s, l]
}
function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][Math.floor(h / 60) % 6]
  return [r + m, g + m, b + m].map((v) => v * 255)
}
function deep(colour, grounds) {
  const [h, s, l] = hsl(colour)
  for (let at = l; at > 0; at -= 0.005) {
    const tried = hex(fromHsl(h, Math.min(s, 0.6), at))
    if (grounds.every((ground) => contrast(tried, ground) >= 4.6)) return tried
  }
  return hex(INK)
}
export function colours(app) {
  const [from, to] = ends(app)
  const own = ends(app)[OWN[app]]
  const pale = [blend(from, WHITE, 0.45), blend(to, WHITE, 0.45)].map(hex)
  const dim = [blend(NIGHT, from, 0.16), blend(NIGHT, to, 0.16)].map(hex)
  const light = { notify_accent: deep(own, [hex(SHADE.light), ...pale]) }
  const dark = { notify_accent: hex(own) }
  if (WIDGETS.includes(app)) {
    Object.assign(light, {
      widget_from: pale[0],
      widget_to: pale[1],
      widget_text: hex(INK),
      widget_muted: light.notify_accent,
    })
    Object.assign(dark, {
      widget_from: dim[0],
      widget_to: dim[1],
      widget_text: hex(blend(own, WHITE, 0.82)),
      widget_muted: hex(own),
    })
  }
  return { light, dark }
}
export const values = (held) => `<?xml version="1.0" encoding="utf-8"?>
<resources>
${Object.entries(held)
  .map(([name, colour]) => `    <color name="${name}">${colour}</color>`)
  .join('\n')}
</resources>
`
export const densities = Object.keys(DENSITIES)
export const resOf = (root, app) => join(root, 'apps/desktop/src-tauri/gen/android/app/src', app, 'res')
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  for (const app of Object.keys(APPS)) {
    for (const density of densities) {
      const dir = join(resOf(root, app), `mipmap-${density}`)
      mkdirSync(dir, { recursive: true })
      for (const [name, bytes] of Object.entries(layers(app, density))) writeFileSync(join(dir, name), bytes)
    }
    if (NOTICES[app]) {
      mkdirSync(join(resOf(root, app), 'drawable'), { recursive: true })
      writeFileSync(join(resOf(root, app), 'drawable', `${NOTICES[app]}.xml`), notice(app))
    }
    const { light, dark } = colours(app)
    for (const [dir, held] of [
      ['values', light],
      ['values-night', dark],
    ]) {
      mkdirSync(join(resOf(root, app), dir), { recursive: true })
      writeFileSync(join(resOf(root, app), dir, 'colors.xml'), values(held))
    }
  }
  writeFileSync(join(root, TILES), tilesJson())
  console.log(
    'the launcher icons, notification icons, widget colours and first screen tiles of Orden Notes, Todo, Chat and Track',
  )
}
