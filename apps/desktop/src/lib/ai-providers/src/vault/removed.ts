import { isString } from '../../../platform/src/api'
import { printIn } from './crypto'
import { only, same, without } from './merge'
import type { Table } from './shelf'

type Seen = Record<string, readonly string[]>
export interface Removed {
  accounts: Seen
  keys: Seen
}
export const NOTHING: Removed = { accounts: {}, keys: {} }
export function noted({ names, base, sent, removed }: Table, what: keyof Removed, id: string, gone: boolean): Removed {
  const others = without(removed[what], [id])
  if (!gone) return { ...removed, [what]: others }
  const seen = [printIn(names[id] ?? ''), base?.keys[id], sent?.base.keys[id]].filter(isString)
  return { ...removed, [what]: { ...others, [id]: [...new Set(seen)] } }
}
export function after(now: Removed, told: Removed): Removed {
  const newer = (what: keyof Removed) => only(now[what], (id, seen) => !same(seen, told[what][id]))
  return { accounts: newer('accounts'), keys: newer('keys') }
}
