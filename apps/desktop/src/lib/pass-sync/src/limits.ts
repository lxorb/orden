import {
  ITEM_TOO_LONG,
  MOST_ITEM_BYTES,
  MOST_ITEMS,
  MOST_VAULTS,
  TOO_MANY_ITEMS,
  TOO_MANY_VAULTS,
} from '@orden/pass/wire'
import { refOf, type Change, type ItemRow, type VaultRow } from './local'
import type { Held } from './rows'

function rowsAfter({ vaults, places }: Held, change: Change = {}): [VaultRow[], ItemRow[]] {
  const owned = new Map([...vaults].map(([id, { row }]) => [id, row]))
  const items = new Map([...places].map(([ref, { row }]) => [ref, row]))
  for (const row of change.vaults ?? []) owned.set(row.id, row)
  for (const row of change.items ?? []) items.set(refOf(row), row)
  return [[...owned.values()].filter((one) => !one.deleted), [...items.values()].filter((one) => !one.deleted)]
}
export function isTooLong({ body }: Pick<ItemRow, 'body'>): boolean {
  return body.length > MOST_ITEM_BYTES
}
interface Excess {
  reason: string
  over: number
}
function excessOf([vaults, items]: [VaultRow[], ItemRow[]]): Map<string, Excess> {
  const inside = new Map<string, number>()
  for (const { vault } of items) inside.set(vault, (inside.get(vault) ?? 0) + 1)
  const past = (reason: string, count: number, most: number) => ({ reason, over: Math.max(0, count - most) })
  return new Map([
    ['vaults', past(TOO_MANY_VAULTS, vaults.filter((one) => one.role === 'owner').length, MOST_VAULTS)],
    ['long', past(ITEM_TOO_LONG, items.filter(isTooLong).length, 0)],
    ...[...inside].map(([vault, count]) => [vault, past(TOO_MANY_ITEMS, count, MOST_ITEMS)] as const),
  ])
}
export function overLimit(held: Held): string | null {
  return [...excessOf(rowsAfter(held)).values()].find((one) => one.over)?.reason ?? null
}
export function keptWithin(held: Held, change: Change): void {
  const was = excessOf(rowsAfter(held))
  for (const [where, { reason, over }] of excessOf(rowsAfter(held, change))) {
    if (over > (was.get(where)?.over ?? 0)) throw new Error(reason)
  }
}
