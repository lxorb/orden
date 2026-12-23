import { isRecord, isString } from './stored'

export const without = <T>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([one]) => one !== key))
export function filledIn<T>(record: Record<string, T>, from: Record<string, T>): Record<string, T> | null {
  const missing = Object.entries(from).filter(([key]) => record[key] === undefined)
  return missing.length ? { ...record, ...Object.fromEntries(missing) } : null
}
export function withOrWithout<T>(record: Record<string, T>, key: string, value: T | null): Record<string, T> {
  return value === null ? without(record, key) : { ...record, [key]: value }
}
export const withNewest = <T>(record: Record<string, T>, key: string, value: T, most: number): Record<string, T> =>
  Object.fromEntries(Object.entries({ ...without(record, key), [key]: value }).slice(-most))
export function readEach<T>(saved: unknown, read: (one: unknown) => T | null): Record<string, T> {
  const all = Object.entries(isRecord(saved) ? saved : {}).map(([key, one]) => [key, read(one)] as const)
  return Object.fromEntries(all.filter((one): one is [string, T] => one[1] !== null))
}
export interface Folded {
  account: string | null
}
export function spacesOf<T>(saved: unknown, own: (one: Record<string, unknown>) => T): Record<string, T & Folded> {
  if (!isRecord(saved)) return {}
  const out: Record<string, T & Folded> = {}
  for (const [root, one] of Object.entries(saved)) {
    if (!isRecord(one)) continue
    out[root] = { ...own(one), account: isString(one.account) ? one.account : null }
  }
  return out
}
export interface Folding<T> {
  fold: (theirs: T, mine: T, unsent: boolean) => T
  same: (one: T, other: T) => boolean
}
export function meet<T>(
  held: (Folded & { sent?: boolean }) | undefined,
  accountId: string,
  mine: T,
  theirs: T,
  { fold, same }: Folding<T>,
  readOnly = false,
): { value: T; tell: boolean } | null {
  const known = held?.account === accountId
  const ours = !readOnly && (!known || held.sent === false)
  const value = ours ? fold(theirs, mine, known) : theirs
  if (held && !ours && same(mine, value)) return null
  return { value, tell: ours && !same(value, theirs) }
}
export function stepBack<Shown extends object>(shown: Shown, rest: Partial<Shown>): Partial<Shown> | null {
  const open = (Object.keys(rest) as (keyof Shown)[]).find((name) => shown[name] !== rest[name])
  return open === undefined ? null : ({ [open]: rest[open] } as Partial<Shown>)
}
