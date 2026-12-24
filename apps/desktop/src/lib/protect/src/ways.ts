import { unlike } from '@orden/contracts'
import { insideItsSpace, isRecord, isString, spacesOf } from '../../platform/src/api'

export type Way = 'password' | 'device'
export type Ways = Record<string, Way>
export const SPACE = ''
const MOST_PROTECTED = 2000
export const isWay = (value: unknown): value is Way => value === 'password' || value === 'device'
export const lockable = (key: string) => insideItsSpace(key.replace(/^[A-Za-z]:/, '_'))
export const fitted = (key: string) => (key.length > 300 ? key.slice(0, 300).replace(/\/?[^/]*$/, '') : key)
export const inSpace = (key: string) => key === SPACE || lockable(key)
function keyed<T>(value: unknown, is: (one: unknown) => one is T): Record<string, T> {
  const all = Object.entries(isRecord(value) ? value : {}).map(([key, one]) => [fitted(key), one] as const)
  return Object.fromEntries(all.filter((one): one is [string, T] => inSpace(one[0]) && is(one[1])))
}
export const protectedMap = (value: unknown): Ways => keyed(value, isWay)
export const isFull = (ways: Ways) => Object.keys(ways).length >= MOST_PROTECTED
export const isOver = (ways: Ways) => Object.keys(ways).length > MOST_PROTECTED
export const TOO_MANY = `at most ${MOST_PROTECTED.toLocaleString('en')} notes and folders of a space can be protected`
export const same = (one: Known, other: Known) => !unlike(one, other).length
type Known = Record<string, Way | null>
export interface Held {
  ways: Ways
  account: string | null
  there?: { space: string; ways: Known }
}
export const spacesIn = (saved: unknown): Record<string, Held> =>
  spacesOf(saved, ({ ways, there }) => ({
    ways: protectedMap(ways),
    ...(isRecord(there) && isString(there.space)
      ? { there: { space: there.space, ways: keyed(there.ways, (one) => one === null || isWay(one)) } }
      : {}),
  }))
export function knownThere(held: Held | undefined, space: string, account: string | null): Known {
  return held?.account === account && held.there?.space === space ? held.there.ways : {}
}
export function sending(held: Held, space: string, account: string) {
  const { ways } = held
  const known = knownThere(held, space, account)
  const keys = Object.keys({ ...known, ...ways })
  if (keys.every((key) => known[key] === ways[key])) return null
  const unsure = keys.map((key) => [key, known[key] === ways[key] ? (ways[key] ?? null) : null] as const)
  const base = unsure.flatMap(([key, way]) => (way ? [[key, way]] : key in ways ? [] : [[key, 'password']]))
  return {
    held: { ...held, account: held.account ?? account, there: { space, ways: Object.fromEntries(unsure) } },
    body: { protected: ways, base: Object.fromEntries(base) as Ways },
  }
}
export function met(held: Held | undefined, space: string, account: string, theirs: Ways, sent?: Ways): Held {
  const mine = held?.ways ?? {}
  const alien = held?.account !== account || isFull(theirs)
  const from: Known = alien ? {} : (sent ?? knownThere(held, space, account))
  const ways: Ways = {}
  for (const key of Object.keys({ ...theirs, ...mine })) {
    const way = mine[key] === from[key] ? theirs[key] : mine[key]
    if (way) ways[key] = way
  }
  return { ways, account, there: { space, ways: theirs } }
}
