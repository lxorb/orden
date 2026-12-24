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
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  const by = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
  if (!by) return null
  const next = at === null ? (by > 0 ? 0 : count - 1) : at + by
  if (next >= 0 && next < count) return next
  return wrap ? (next < 0 ? count - 1 : 0) : at
}
export function walk(key: string, at: number, labels: string[], from: Walk): Step {
  if (!labels.length) return { walk: from, took: false }
  const cursor = stepped(key, from.cursor, labels.length, true)
  if (cursor !== null) return { walk: { ...from, cursor }, took: true }
  if (key === 'Tab') return { walk: from, took: false, shut: true }
  if (key === 'Enter' || key === ' ')
    return { walk: from, took: true, shut: true, ...(from.cursor !== null && { chose: from.cursor }) }
  if (key.length !== 1) return { walk: from, took: false }
  const { typed, typedAt, found } = spelled(from, key, at, labels)
  return { walk: { cursor: found >= 0 ? found : from.cursor, typed, typedAt }, took: true }
}
