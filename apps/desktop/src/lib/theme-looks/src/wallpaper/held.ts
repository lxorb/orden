import { type Rgb, type Span } from '../../../theme/src/api'
import { isNumber, isRecord, isString, parsed, storedText } from '../../../platform/src/api'

export const WALLPAPER_THEME = 'wallpaper'
export const WALLPAPER_KEY = 'orden:wallpaper'
export const DARK_KEY = 'orden:wallpaper-dark'
interface Side {
  floor: number
  ground: string
}
export interface Held {
  picture: string
  source?: string
  blur: number
  tone?: string
  span?: Span
  mean?: string
  focus: [number, number]
  dark?: Side
  light?: Side
}
const PICTURE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
const COLOUR = /^#[0-9a-f]{6}$/i
function sideOf(said: unknown): Side | null {
  if (!isRecord(said) || !isNumber(said.floor) || !isString(said.ground)) return null
  if (said.floor < 0 || said.floor > 1 || !COLOUR.test(said.ground)) return null
  return { floor: said.floor, ground: said.ground }
}
function rgb(said: unknown): Rgb | null {
  if (!Array.isArray(said) || said.length !== 3) return null
  return said.every((one) => isNumber(one) && one >= 0 && one <= 255) ? (said as unknown as Rgb) : null
}
function spanOf(said: unknown): Span | undefined {
  if (!isRecord(said)) return undefined
  const least = rgb(said.least)
  const most = rgb(said.most)
  return least && most ? { least, most } : undefined
}
function focusOf(said: unknown): [number, number] {
  const [x, y] = Array.isArray(said) && said.length === 2 ? (said as unknown[]) : []
  const inside = (one: number) => Math.min(1, Math.max(0, one))
  return isNumber(x) && isNumber(y) ? [inside(x), inside(y)] : [0.5, 0.5]
}
const read = new Map<string, { text: string | null; held: Held | null }>()
function heldIn(text: string | null): Held | null {
  const said = parsed(text)
  if (!isRecord(said) || !isString(said.picture) || !isNumber(said.blur)) return null
  if (!PICTURE.test(said.picture)) return null
  const dark = sideOf(said.dark)
  const light = sideOf(said.light)
  const span = spanOf(said.span)
  if (!span && (!dark || !light)) return null
  return {
    picture: said.picture,
    blur: said.blur,
    ...(isString(said.source) ? { source: said.source } : {}),
    ...(isString(said.tone) ? { tone: said.tone } : {}),
    ...(span ? { span } : {}),
    ...(isString(said.mean) && COLOUR.test(said.mean) ? { mean: said.mean } : {}),
    focus: focusOf(said.focus),
    ...(dark && light ? { dark, light } : {}),
  }
}
function heldAt(key: string): Held | null {
  const text = storedText(key)
  const last = read.get(key)
  if (last?.text === text) return last.held
  const held = heldIn(text)
  read.set(key, { text, held })
  return held
}
export function heldWallpaper(): Held | null {
  return heldAt(WALLPAPER_KEY)
}
export function heldDark(): Held | null {
  return heldAt(DARK_KEY)
}
