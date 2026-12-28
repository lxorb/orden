import { type Base, refusedPattern } from '@orden/bases'
import { type Into, pathOf } from '@orden/contracts'
import { trustsHtmlAt } from '../../sharing/src/api'

const copies = new WeakMap<Base, Base>()
export function guardedAt(base: Base, from: Into): Base | null {
  if (typeof from !== 'object' && trustsHtmlAt(pathOf(from))) return base
  if (refusedPattern(base) !== null) return null
  const known = copies.get(base)
  if (known) return known
  const copy = { ...base, guarded: true }
  copies.set(base, copy)
  return copy
}
