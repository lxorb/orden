import type { Point } from './pointer'

function chance(seed: number): () => number {
  let state = seed | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}
const NEAR: Record<string, string> = {
  a: 's',
  e: 'r',
  i: 'o',
  o: 'p',
  n: 'm',
  r: 't',
  s: 'd',
  t: 'y',
  l: 'k',
  u: 'i',
  h: 'j',
  d: 'f',
  c: 'v',
  m: 'n',
}
export interface Keys {
  times: number[]
  shown: string[]
  took: number
}
export function keysOf(given: string | readonly string[], seed: number, pace = 1, slips = true): Keys {
  const units = typeof given === 'string' ? Array.from(given) : given
  const draw = chance(seed)
  const times: number[] = [0]
  const shown: string[] = ['']
  let at = 0
  let out = ''
  let lastSlip = -20
  const press = (next: string, gap: number) => {
    at += gap * pace
    out = next
    times.push(at)
    shown.push(out)
  }
  for (let index = 0; index < units.length; index++) {
    const key = units[index] ?? ''
    const before = (units[index - 1] ?? '').slice(-1)
    let gap = 55 + 95 * draw() + (key.length > 1 ? 180 + 160 * draw() : 0)
    if (before === ' ') gap += 40 + 150 * draw()
    if (/[.,:;!?]/.test(before)) gap += 160 + 240 * draw()
    if (before === '\n') gap += 260 + 260 * draw()
    if (/[A-Z#*|$`[\]()]/.test(key)) gap += 50 + 60 * draw()
    const wrong = NEAR[key]
    if (slips && wrong && index - lastSlip > 14 && index > 3 && draw() < 0.06) {
      lastSlip = index
      press(out + wrong, gap)
      const next = units[index + 1] ?? ''
      const extra = draw() < 0.5 && /^[a-z]$/.test(next)
      if (extra) press(out + next, 70 + 60 * draw())
      press(out.slice(0, -1), 260 + 220 * draw())
      if (extra) press(out.slice(0, -1), 70 + 30 * draw())
      gap = 110 + 90 * draw()
    }
    press(out + key, gap)
  }
  return { times, shown, took: at }
}
export function typedAt(keys: Keys, ms: number): string {
  let low = 0
  let high = keys.times.length - 1
  if (ms < 0) return ''
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if ((keys.times[middle] ?? Infinity) <= ms) low = middle
    else high = middle - 1
  }
  return keys.shown[low] ?? ''
}
export interface Move {
  at: number
  to: () => Point | null
  press?: boolean
  drag?: boolean
}
export const PAUSE = 160
const PRESSED = 240
export const jerk = (value: number) => value * value * value * (10 + value * (6 * value - 15))
export const clamp = (value: number) => Math.min(1, Math.max(0, value))
export function travel(from: Point, to: Point, left: number, room: number): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const far = Math.hypot(dx, dy)
  const took = Math.min(320 + 150 * Math.log2(1 + far / 40), Math.max(1, room))
  const by = jerk(1 - clamp(left / took) ** 1.4)
  const bow = 0.03 * clamp((far - 160) / 480) * 4 * by * (1 - by)
  return { x: from.x + dx * by, y: from.y + dy * by - Math.abs(dx) * bow }
}
export function walker(moves: readonly Move[]): (ms: number) => { at: Point | null; press: number } {
  let leg = -1
  let left = 0
  let pressed = Infinity
  let from: Point | null = null
  let at: Point | null = null
  return (ms) => {
    const now = moves.filter((one) => one.at <= ms).length
    const after = moves[now]
    if (now !== leg) {
      leg = now
      const before = moves[now - 1]
      const goal = before?.to()
      from = goal ?? at
      pressed = goal && before?.press ? before.at + PAUSE : Infinity
      left = before?.press ? before.at + PAUSE + PRESSED * 0.5 : ms
    }
    const end = after?.to()
    if (!end) left = Math.max(left, ms)
    at = from && after && end ? travel(from, end, after.at - ms, after.at - left) : from
    return { at, press: ms < pressed ? 0 : Math.max(1 - (ms - pressed) / PRESSED, after?.drag ? 0.55 : 0) }
  }
}
