import { atLeast, type Vault } from '@orden/pass/types'
import type { InvitedRole } from './share'

export const INVITED_ROLES: readonly InvitedRole[] = ['viewer', 'editor', 'manager']
type Held = Pick<Vault, 'role' | 'hidePasswordsFromViewers'>
export function hidesPasswords(vault: Held): boolean {
  return vault.role === 'viewer' && vault.hidePasswordsFromViewers
}
export function mayEdit(vault: Pick<Vault, 'role'> | null | undefined): boolean {
  return atLeast(vault?.role ?? 'viewer', 'editor')
}
export function mayManage(vault: Pick<Vault, 'role'>): boolean {
  return atLeast(vault.role, 'manager')
}
export function mayHandOn(vault: Pick<Vault, 'role'>): boolean {
  return vault.role === 'owner'
}
