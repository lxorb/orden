import { decoded, quietly } from '../../platform/src/api'

export type Ink = 'dark' | 'light'
const SIZE = 32
const SOLID = 128
const GREY = 32
const STRAY = 0.03
const HUED = 0.8
const ONE_HUE = 0.9
const DARKEST = { grey: 0.09, hued: 0.045 }
const LIGHTEST = { grey: 0.4, hued: 0.85 }
function linear(channel: number): number {
  const part = channel / 255
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
}
export function inkOfPixels(rgba: ArrayLike<number>): Ink | null {
  const lights: number[] = []
  let hued = 0
  let [along, across] = [0, 0]
  for (let at = 0; at + 3 < rgba.length; at += 4) {
    if ((rgba[at + 3] ?? 0) < SOLID) continue
    const [r, g, b] = [rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0]
    lights.push(0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b))
    if (Math.max(r, g, b) - Math.min(r, g, b) <= GREY) continue
    const [x, y] = [r - (g + b) / 2, (Math.sqrt(3) / 2) * (g - b)]
    const far = Math.hypot(x, y)
    hued++
    along += x / far
    across += y / far
  }
  if (!lights.length) return null
  const share = hued / lights.length
  if (share > STRAY && (share < HUED || Math.hypot(along, across) / hued < ONE_HUE)) return null
  const kind = share > STRAY ? 'hued' : 'grey'
  const stray = Math.floor(lights.length * STRAY)
  lights.sort((one, other) => one - other)
  if ((lights[lights.length - 1 - stray] ?? 1) < DARKEST[kind]) return 'dark'
  return (lights[stray] ?? 0) > LIGHTEST[kind] ? 'light' : null
}
async function pictureOf(src: string): Promise<Blob | null> {
  if (src.startsWith('data:')) {
    return new Blob([(await decoded(src)) as Uint8Array<ArrayBuffer>], { type: /^data:([^;,]*)/.exec(src)?.[1] ?? '' })
  }
  const answer = await fetch(src, { credentials: 'omit' })
  return answer.ok ? answer.blob() : null
}
export async function inkIn(src: string): Promise<Ink | null | undefined> {
  const blob = await pictureOf(src).catch(quietly)
  if (!blob) return undefined
  if (blob.type.includes('svg') && (await blob.text()).includes('prefers-color-scheme')) return null
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    const pen = canvas.getContext('2d', { willReadFrequently: true })
    if (!pen) return undefined
    pen.drawImage(image, 0, 0, SIZE, SIZE)
    return inkOfPixels(pen.getImageData(0, 0, SIZE, SIZE).data)
  } catch (error: unknown) {
    quietly(error)
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}
