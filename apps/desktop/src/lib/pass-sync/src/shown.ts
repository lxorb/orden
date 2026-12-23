import type { Item, Vault } from '@orden/pass/types'
import { refOf, type ItemRef } from './local'
import { withMade } from './rows'

export interface Shown {
  vaults: Vault[]
  goneVaults: string[]
  items: Item[]
  goneItems: ItemRef[]
}
export function nothingShown(): Shown {
  return { vaults: [], goneVaults: [], items: [], goneItems: [] }
}
export function isShown(update: Shown): boolean {
  return update.vaults.length + update.goneVaults.length + update.items.length + update.goneItems.length > 0
}
export function shownAfter(
  vaults: readonly Vault[],
  items: readonly Item[],
  update: Shown,
): { vaults: Vault[]; items: Item[] } {
  const goneItems = new Set(update.goneItems.map(refOf))
  const stays = (vault: string) => !update.goneVaults.includes(vault)
  return {
    vaults: withMade(vaults, update.vaults).filter((one) => stays(one.id)),
    items: withMade(
      items.filter((one) => stays(one.vault) && !goneItems.has(refOf(one))),
      update.items,
    ),
  }
}
