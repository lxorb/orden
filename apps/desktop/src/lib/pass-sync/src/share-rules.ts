import { atLeast, type Item, type Vault } from '@orden/pass/types'
import type { InvitedRole } from './share'

export const INVITED_ROLES: readonly InvitedRole[] = ['viewer', 'editor', 'manager']
type Held = Pick<Vault, 'role' | 'hidePasswordsFromViewers'>
export function hidesPasswords(vault: Held): boolean {
  return vault.role === 'viewer' && vault.hidePasswordsFromViewers
}
export function isOwn(vault: Pick<Vault, 'role' | 'shared'> | undefined): boolean {
  return vault?.role === 'owner' && !vault.shared
}
export function mayEdit(vault: Pick<Vault, 'role'> | null | undefined): boolean {
  return atLeast(vault?.role ?? 'viewer', 'editor')
}
export function mayEditItem(item: Pick<Item, 'vault'>, vaults: readonly Vault[]): boolean {
  return mayEdit(vaults.find((one) => one.id === item.vault))
}
export function vaultForNew(vaults: readonly Vault[], ...wanted: (string | null)[]): string | null {
  const open = vaults.filter(mayEdit).map((one) => one.id)
  return wanted.find((one) => one !== null && open.includes(one)) ?? vaults.find(isOwn)?.id ?? null
}
export function mayManage(vault: Pick<Vault, 'role'>): boolean {
  return atLeast(vault.role, 'manager')
}
export function mayHandOn(vault: Pick<Vault, 'role'>): boolean {
  return vault.role === 'owner'
}
