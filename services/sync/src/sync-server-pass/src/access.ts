import { atLeast, type Role, ROLES } from '@orden/pass/types'
import type { Context } from 'hono'
import type { App, Env } from '../../sync-server/src/api'
import { NO_SUCH_VAULT, NOT_YOUR_ROLE, ROTATED } from './refusals'
import { VAULT_SELECT, type VaultDb } from './rows'

export async function membershipOf(env: Env, vault: string, email: string): Promise<VaultDb | null> {
  return await env.DB.prepare(`${VAULT_SELECT} where m.vault_id = ? and m.email = ?`)
    .bind(vault, email)
    .first<VaultDb>()
}
export async function vaultFor(context: Context<App>, id: string, wanted: Role): Promise<VaultDb | Response> {
  const held = await membershipOf(context.env, id, context.get('user').email)
  if (held?.state !== 'active' || held.deleted_at !== null) return context.json({ error: NO_SUCH_VAULT }, 404)
  return atLeast(held.role, wanted) ? held : context.json({ error: NOT_YOUR_ROLE }, 403)
}
export function rotated(context: Context<App>, held: VaultDb): Response {
  return context.json({ error: ROTATED, keyVersion: held.key_version }, 409)
}
export function holdsSql(vault: string, email: string, wanted: Role): string {
  const roles = ROLES.filter((role) => atLeast(role, wanted))
    .map((role) => `'${role}'`)
    .join(', ')
  return `exists (select 1 from pass_members m join pass_vaults v on v.id = m.vault_id
                   where m.vault_id = ${vault} and m.email = ${email} and m.state = 'active'
                     and v.deleted_at is null and m.role in (${roles}))`
}
