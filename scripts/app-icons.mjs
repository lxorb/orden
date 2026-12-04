import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLUSH, GRID, INK, SKY, inSquircle, png, wash } from './mark.mjs'

export const T = 136
export const GAP = 22
export const R = 34
export const WIDE = 528
const STEP = T + GAP
const SEEN = (GRID * 72) / 108
export const SAFE = (GRID * 33) / 108
export const SCALE = (0.6 * SEEN) / WIDE
const STROKE = 96
const TICK = 100
const MARK_BARS = [
  [0, 0, WIDE - STEP, T],
  [WIDE - T, 0, WIDE, WIDE - STEP],
  [STEP, WIDE - T, WIDE, WIDE],
  [0, STEP, T, WIDE],
]
const box = ([x0, y0, x1, y1], r = R) => ({
  corners: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ],
  r,
})
const turned = (points, [ox, oy], degrees) => {
  const a = (degrees * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return points.map(([x, y]) => [ox + (x - ox) * c - (y - oy) * s, oy + (x - ox) * s + (y - oy) * c])
}
function elbow([cx, cy], thick, up, along, degrees) {
  const h = thick / 2
  const corners = [
    [cx - h, cy - up],
    [cx + h, cy - up],
    [cx + h, cy - h],
    [cx + h + along, cy - h],
    [cx + h + along, cy + h],
    [cx - h, cy + h],
  ]
  return { corners: turned(corners, [cx, cy], degrees), r: (R * thick) / T }
}
const disc = (cx, cy, radius) => ({ circle: [cx, cy, radius] })
export const APPS = {
  notes: { bars: MARK_BARS, shape: MARK_BARS.map((bar) => box(bar)) },
  todo: { shape: [box([0, 0, WIDE, WIDE]), elbow([215, 360], TICK, 150, 250, -45)] },
  chat: {
    shape: [
      box([0, 0, 560, 400]),
      box([0, 400 + GAP, T, 400 + GAP + T]),
      box([90, 105, 470, 175]),
      box([90, 230, 330, 300]),
    ],
  },
  track: {
    shape: [disc(0, 0, 300), disc(0, 0, 300 - STROKE), elbow([0, 0], STROKE, 150, 110, 0)],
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
function extent(shape) {
  const points = shape.flatMap((part) =>
    part.circle
      ? [
          [part.circle[0] - part.circle[2], part.circle[1] - part.circle[2]],
          [part.circle[0] + part.circle[2], part.circle[1] + part.circle[2]],
        ]
      : part.corners,
  )
  return points.reduce(
    ([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
}
function middleOf(app) {
  if (APPS[app].bars) return centre(APPS[app].bars)
  const [x0, y0, x1, y1] = extent(APPS[app].shape)
  return [(x0 + x1) / 2, (y0 + y1) / 2]
}
function outlines(app, middle, scale) {
  const [cx, cy] = middleOf(app)
  const at = ([x, y]) => [middle + (x - cx) * scale, middle + (y - cy) * scale]
  return APPS[app].shape.map((part) => {
    if (part.circle) {
      const [x, y] = at(part.circle)
      return { circle: [x, y, part.circle[2] * scale] }
    }
    return { corners: part.corners.map(at), r: part.r * scale }
  })
}
export const outlined = (app) => outlines(app, GRID / 2, SCALE)
function turns(corners) {
  return corners.map((point, at) => {
    const before = corners[(at + corners.length - 1) % corners.length]
    const after = corners[(at + 1) % corners.length]
    const into = [point[0] - before[0], point[1] - before[1]]
    const out = [after[0] - point[0], after[1] - point[1]]
    const lengthIn = Math.hypot(...into)
    const lengthOut = Math.hypot(...out)
    return {
      point,
      into: [into[0] / lengthIn, into[1] / lengthIn],
      out: [out[0] / lengthOut, out[1] / lengthOut],
      convex: into[0] * out[1] - into[1] * out[0] > 0,
    }
  })
}
function rounded({ corners, r }) {
  return turns(corners).map(({ point, into, out, convex }) => {
    const radius = convex ? r : 0
    return {
      from: [point[0] - into[0] * radius, point[1] - into[1] * radius],
      to: [point[0] + out[0] * radius, point[1] + out[1] * radius],
      centre: [point[0] - into[0] * radius + out[0] * radius, point[1] - into[1] * radius + out[1] * radius],
      radius,
    }
  })
}
const ARC_STEPS = 24
function traced(part) {
  if (part.circle) {
    const [cx, cy, radius] = part.circle
    return Array.from({ length: ARC_STEPS * 4 }, (_, at) => {
      const a = (at / (ARC_STEPS * 4)) * 2 * Math.PI
      return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)]
    })
  }
  return rounded(part).flatMap(({ from, to, centre: [cx, cy], radius }) => {
    if (!radius) return [from]
    const start = Math.atan2(from[1] - cy, from[0] - cx)
    let sweep = Math.atan2(to[1] - cy, to[0] - cx) - start
    if (sweep > Math.PI) sweep -= 2 * Math.PI
    if (sweep < -Math.PI) sweep += 2 * Math.PI
    return Array.from({ length: ARC_STEPS + 1 }, (_, at) => {
      const a = start + (sweep * at) / ARC_STEPS
      return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)]
    })
  })
}
function filler(parts) {
  const edges = parts.flatMap((part) => {
    const points = traced(part)
    return points.map((point, at) => [point, points[(at + 1) % points.length]])
  })
  const rows = new Map()
  return (x, y) => {
    let crossings = rows.get(y)
    if (!crossings) {
      crossings = edges
        .filter(([[, ay], [, by]]) => ay <= y !== by <= y)
        .map(([[ax, ay], [bx, by]]) => ax + ((y - ay) / (by - ay)) * (bx - ax))
      rows.set(y, crossings)
    }
    return crossings.filter((one) => one < x).length % 2 === 1
  }
}
const n = (value) => String(Number(value.toFixed(3)))
function pathOf(parts) {
  return parts
    .map((part) => {
      if (part.circle) {
        const [cx, cy, r] = part.circle
        const arc = (x) => `A${n(r)},${n(r)} 0 1 1 ${n(x)},${n(cy)}`
        return `M${n(cx + r)},${n(cy)} ${arc(cx - r)} ${arc(cx + r)} Z`
      }
      const turnsOf = rounded(part)
      return [
        `M${n(turnsOf[0].to[0])},${n(turnsOf[0].to[1])}`,
        ...[...turnsOf.slice(1), turnsOf[0]].flatMap(({ from, to, radius }) => [
          `L${n(from[0])},${n(from[1])}`,
          ...(radius ? [`A${n(radius)},${n(radius)} 0 0 1 ${n(to[0])},${n(to[1])}`] : []),
        ]),
        'Z',
      ].join(' ')
    })
    .join(' ')
}
function painter(app) {
  const inked = filler(outlined(app))
  const ground = (x, y) => wash(x, y, SEEN)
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
const TILE_SCALE = (SCALE * TILE) / SEEN
export function tiles() {
  return Object.fromEntries(TILED.map((app) => [app, { path: pathOf(outlines(app, TILE / 2, TILE_SCALE)) }]))
}
export function tilesJson() {
  const one = ([app, { path }]) => [`  "${app}": {`, `    "path": "${path}"`, `  }`].join('\n')
  return `{\n${Object.entries(tiles()).map(one).join(',\n')}\n}\n`
}
export const NOTICE = 24
export const LIVE = 20
export const NOTICES = { todo: 'ic_reminder', chat: 'ic_chat', track: 'ic_track' }
export const WIDGETS = ['notes', 'todo', 'track']
const reach = Object.keys(APPS)
  .flatMap((app) => {
    const [cx, cy] = middleOf(app)
    const [x0, y0, x1, y1] = extent(APPS[app].shape)
    return [cx - x0, x1 - cx, cy - y0, y1 - cy]
  })
  .reduce((most, one) => Math.max(most, one), 0)
export const SMALL = LIVE / 2 / reach
export const small = (app) => outlines(app, NOTICE / 2, SMALL)
export function notice(app) {
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${NOTICE}dp"
    android:height="${NOTICE}dp"
    android:viewportWidth="${NOTICE}"
    android:viewportHeight="${NOTICE}">
    <path
        android:fillColor="#FFFFFFFF"
        android:fillType="evenOdd"
        android:pathData="${pathOf(small(app))}" />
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
const ends = () => [SKY, BLUSH]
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
