import { sought } from '@orden/markdown/words'

export interface Spelling {
  typed: string
  typedAt: number
}
export interface Walk extends Spelling {
  cursor: number | null
}
export interface Step {
  walk: Walk
  took: boolean
  chose?: number
  shut?: boolean
}
export type Followed = (now: readonly string[]) => number
export function followed(was: readonly string[], at: number): Followed {
  const alone = (names: readonly string[]) => names.filter((one) => one === was[at]).length === 1
  return (now) => {
    if (now.length === was.length && now.every((one, index) => one === was[index])) return at
    return alone(was) && alone(now) ? now.findIndex((one) => one === was[at]) : -1
  }
}
const SPELLING = 600
export function spelled(
  from: Spelling,
  key: string,
  at: number,
  labels: readonly string[],
): Spelling & { found: number } {
  const typed = (at - from.typedAt > SPELLING ? '' : from.typed) + sought(key)
  const found = labels.findIndex((one) => sought(one.trim()).startsWith(typed))
  return { typed, typedAt: at, found }
}
export function opensAt(index: number): Walk {
  return { cursor: index >= 0 ? index : null, typed: '', typedAt: 0 }
}
export function stepped(key: string, at: number | null, count: number, wrap = false): number | null {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowDown':
      if (at === null) return 0
      return at + 1 < count ? at + 1 : wrap ? 0 : at
    case 'ArrowUp':
      if (at === null) return count - 1
      return at > 0 ? at - 1 : wrap ? count - 1 : at
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}
export function walk(key: string, at: number, labels: string[], from: Walk): Step {
  const stay = { ...from }
  if (!labels.length) return { walk: stay, took: false }
  const cursor = stepped(key, from.cursor, labels.length, true)
  if (cursor !== null) return { walk: { ...stay, cursor }, took: true }
  switch (key) {
    case 'Enter':
    case ' ':
      return from.cursor === null
        ? { walk: stay, took: true, shut: true }
        : { walk: stay, took: true, chose: from.cursor, shut: true }
    case 'Tab':
      return { walk: stay, took: false, shut: true }
    default: {
      if (key.length !== 1) return { walk: stay, took: false }
      const { typed, typedAt, found } = spelled(from, key, at, labels)
      return { walk: { cursor: found >= 0 ? found : from.cursor, typed, typedAt }, took: true }
    }
  }
}
