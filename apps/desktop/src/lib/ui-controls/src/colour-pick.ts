import { hexOf, rgbOf } from '../../theme/src/api'

export interface Hsv {
  hue: number
  saturation: number
  value: number
}
const clamp = (value: number, least = 0, most = 1) => Math.min(most, Math.max(least, value))
export function hsvOf(colour: string): Hsv | null {
  const rgb = rgbOf(colour)
  if (!rgb) return null
  const [r, g, b] = rgb.map((one) => one / 255) as [number, number, number]
  const most = Math.max(r, g, b)
  const span = most - Math.min(r, g, b)
  let hue = 0
  if (span) {
    if (most === r) hue = ((g - b) / span) % 6
    else if (most === g) hue = (b - r) / span + 2
    else hue = (r - g) / span + 4
  }
  return { hue: (hue * 60 + 360) % 360, saturation: most ? span / most : 0, value: most }
}
export function hexOfHsv({ hue, saturation, value }: Hsv): string {
  const h = (((hue % 360) + 360) % 360) / 60
  const s = clamp(saturation)
  const v = clamp(value)
  const channel = (n: number) => {
    const k = (n + h) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return hexOf([channel(5) * 255, channel(3) * 255, channel(1) * 255])
}
export function typedHex(text: string): string | null {
  const bare = text.trim().replace(/^#/, '').toLowerCase()
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/.test(bare)) return null
  return `#${bare.length === 3 ? bare.replace(/./g, '$&$&') : bare}`
}
export const within = clamp
