import { cubicInOut, cubicOut } from 'svelte/easing'
import { after, onceAFrame } from '../../platform/src/api'
import {
  asleep,
  closed,
  drawn,
  isEye,
  NUMBERS,
  numbers,
  redrawn,
  type Drawn,
  type Face,
  type Frame,
  type Look,
  type Part,
} from './faces'

export const IDLE = { least: 1800, most: 5000 } as const
export const MOVES = 3
const WAKES = 160
const SHUTS = { ms: 70, ease: cubicInOut }
const OPENS = { ms: 170, ease: cubicOut }
const LOOKS = { ms: 260, ease: cubicInOut }
interface Turn {
  from: Drawn
  to: Drawn
  ms: number
  ease: (t: number) => number
}
const strokes = (part: Part) => part.join().replace(NUMBERS, '')
const lids = (face: Drawn) => face.filter((part, at) => isEye(at) && String(part) === String(closed(part))).length
export function turns(from: Drawn, to: Drawn): Turn[] {
  const same = from.map((part, at) => strokes(part) === strokes(to[at] ?? []))
  const turn = (a: Drawn, b: Drawn): Turn => {
    const more = lids(b) - lids(a)
    return { from: a, to: b, ...(more > 0 ? SHUTS : more < 0 ? OPENS : LOOKS) }
  }
  const blinking = (face: Drawn) => asleep(face).map((part, at) => (same[at] ? (from[at] ?? part) : part))
  const all = same.every(Boolean) ? [turn(from, to)] : [turn(from, blinking(from)), turn(blinking(to), to)]
  return all.filter((one) => String(one.from) !== String(one.to))
}
export function during({ from, to, ms, ease }: Turn, passed: number): Drawn {
  if (passed >= ms) return to
  const t = passed / ms
  const late = Math.max(0, t * 1.3 - 0.3)
  return from.map((part, at) =>
    part.map((path, i) => {
      const next = to[at]?.[i] ?? path
      if (next === path) return path
      const goal = numbers(next)
      const share = ease(isEye(at) && i === 0 ? late : t)
      return redrawn(path, (n, nth) => n + ((goal[nth] ?? n) - n) * share)
    }),
  )
}
export function animate(
  look: Look,
  show: (now: Drawn, prop: Face['prop']) => void,
  { from = asleep(drawn(look.rest)), moves = MOVES, random = Math.random } = {},
): () => void {
  let now: Drawn = from
  let left = moves
  let stop: () => void
  const pose = (face: Face, then: () => void) => {
    const go = ([turn, ...rest]: Turn[]) => {
      if (!turn) {
        then()
        return
      }
      const began = performance.now()
      const frame = onceAFrame(() => {
        const passed = performance.now() - began
        now = during(turn, passed)
        show(now, face.prop)
        if (passed < turn.ms) frame()
        else go(rest)
      })
      stop = () => frame.cancel()
      frame()
    }
    show(now, face.prop)
    go(turns(now, drawn(face)))
  }
  const idle = () => {
    if (left-- > 0) stop = after(move, IDLE.least + random() * (IDLE.most - IDLE.least))
  }
  const move = () => play(look.moves[Math.floor(random() * look.moves.length)] ?? [])
  const play = ([frame, ...rest]: readonly Frame[]) => {
    if (frame) pose({ ...look.rest, ...frame.change }, () => (stop = after(() => play(rest), frame.ms)))
    else pose(look.rest, idle)
  }
  show(now, look.rest.prop)
  stop = after(() => play([]), WAKES)
  return () => stop()
}
