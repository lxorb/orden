import { deflateSync } from 'node:zlib'

export const GRID = 1024
export const SKY = [0xbf, 0xdd, 0xfb]
export const BLUSH = [0xe7, 0xc6, 0xec]
export const INK = [0x1c, 0x22, 0x33]
const T = 136
const GAP = 22
const A = 248
const B = 776
const R = 34
const barsOf = (a, b, t) => {
  const m = b - t
  return [
    [a, a, m - GAP, a + t],
    [m, a, b, m - GAP],
    [a + t + GAP, m, b, b],
    [a, a + t + GAP, a + t, b],
  ]
}
const BARS = barsOf(A, B, T)
function inRoundedRect(x, y, [x0, y0, x1, y1]) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + R), x1 - R)
  const cy = Math.min(Math.max(y, y0 + R), y1 - R)
  return (x - cx) ** 2 + (y - cy) ** 2 <= R * R
}
export function onBars(x, y, size = GRID) {
  const k = GRID / size
  const gx = GRID / 2 + (x - GRID / 2) * k
  const gy = GRID / 2 + (y - GRID / 2) * k
  return BARS.some((bar) => inRoundedRect(gx, gy, bar))
}
function onBarsOfPixels(pixels) {
  const whole = (v) => (Math.round((v * pixels) / GRID) * GRID) / pixels
  const bars = barsOf(whole(A), whole(B), whole(T))
  return (x, y) => bars.some((bar) => inRoundedRect(x, y, bar))
}
export function inSquircle(x, y, size = GRID) {
  const a = size / 2
  const dx = Math.abs(x - GRID / 2) / a
  const dy = Math.abs(y - GRID / 2) / a
  return dx ** 5 + dy ** 5 <= 1
}
const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t)
export function wash(x, y, size = GRID) {
  const o = (GRID - size) / 2
  const u = (x - o) / size
  const v = (y - o) / size
  let colour = mix(SKY, BLUSH, Math.min(Math.max((u + v) / 2, 0), 1))
  const glow = (cu, cv, c) => {
    const d = Math.hypot(u - cu, v - cv) / 0.6
    if (d < 1) colour = mix(colour, c, 0.55 * (1 - d))
  }
  glow(0.16, 0.16, SKY)
  glow(0.84, 0.84, BLUSH)
  return colour
}
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
function encode(size, type, raw, palette, alpha) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = type
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...(palette ? [chunk('PLTE', palette), chunk('tRNS', alpha)] : []),
    chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
function indexed(size, rgba) {
  for (let step = 3; ; step++) {
    const round = (v) => Math.min(255, Math.round(v / step) * step)
    const index = new Map()
    const raw = Buffer.alloc(size * (size + 1))
    let fits = true
    for (let y = 0; y < size && fits; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4
        const a = rgba[i + 3]
        const key = a ? [round(rgba[i]), round(rgba[i + 1]), round(rgba[i + 2]), a].join() : '0,0,0,0'
        let at = index.get(key)
        if (at === undefined) {
          if (index.size === 256) {
            fits = false
            break
          }
          at = index.size
          index.set(key, at)
        }
        raw[y * (size + 1) + 1 + x] = at
      }
    }
    if (!fits) continue
    const colours = [...index.keys()].map((key) => key.split(',').map(Number))
    const palette = Buffer.from(colours.flatMap(([r, g, b]) => [r, g, b]))
    const alpha = Buffer.from(colours.map((c) => c[3]))
    return encode(size, 3, raw, palette, alpha)
  }
}
export function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(0, 0)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(([size, data], i) => {
    const at = 6 + 16 * i
    head[at] = size >= 256 ? 0 : size
    head[at + 1] = size >= 256 ? 0 : size
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(data.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...images.map(([, data]) => data)])
}
const SS = 4
export function png(size, at, { grey = false, small = false, opaque = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0]
      let hits = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const found = at(((x + (sx + 0.5) / SS) / size) * GRID, ((y + (sy + 0.5) / SS) / size) * GRID)
          if (found === null) continue
          const c = grey ? [found, found, found] : found
          sum[0] += c[0]
          sum[1] += c[1]
          sum[2] += c[2]
          hits++
        }
      }
      const i = (y * size + x) * 4
      for (let k = 0; k < 3; k++) rgba[i + k] = hits ? Math.round(sum[k] / hits) : 0
      rgba[i + 3] = Math.round((hits / (SS * SS)) * 255)
    }
  }
  if (small) return indexed(size, rgba)
  const channels = grey ? 2 : opaque ? 3 : 4
  const raw = Buffer.alloc(size * (size * channels + 1))
  for (let y = 0; y < size; y++) {
    const row = y * (size * channels + 1)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const out = row + 1 + x * channels
      if (grey) {
        raw[out] = rgba[i]
        raw[out + 1] = rgba[i + 3]
      } else rgba.copy(raw, out, i, i + channels)
    }
  }
  return encode(size, grey ? 4 : opaque ? 2 : 6, raw)
}
export function windowsIcon() {
  const drawn = [32, 16, 20, 24, 28, 40, 48, 64, 256].map((size) => {
    const bars = onBarsOfPixels(size)
    return [size, png(size, (x, y) => (inSquircle(x, y) ? (bars(x, y) ? INK : wash(x, y)) : null))]
  })
  return ico(drawn)
}
