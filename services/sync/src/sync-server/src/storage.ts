import type { Env } from './types'

export const QUOTA = 10 * 1024 * 1024 * 1024
const NOTES_USED = (user: string) => `(select coalesce(sum(n.size), 0)
          from notes n join spaces s on s.id = n.space_id
         where s.user_id = ${user} and n.kind != 'file')`
const BLOBS_USED = (user: string) => `(select coalesce(sum(size), 0) from blobs where user_id = ${user})`
const PASS_USED = (user: string) => `(select coalesce(sum(size), 0) from pass_file_parts where user_id = ${user})`
const PASS_ROWS_USED = (rows: string, user: string) =>
  `(select coalesce(sum(length(r.body) + length(r.key)), 0) from ${rows} r
     join pass_vaults v on v.id = r.vault_id where v.owner_id = ${user})`
const PASS_ITEMS_USED = (user: string) =>
  `${PASS_ROWS_USED('pass_items', user)} + ${PASS_ROWS_USED('pass_versions', user)}`
const USED = (user: string) =>
  `${NOTES_USED(user)} + ${BLOBS_USED(user)} + ${PASS_USED(user)} + ${PASS_ITEMS_USED(user)}`
const LIMIT = (user: string) => `coalesce((select storage_limit from users where id = ${user}), ${String(QUOTA)})`
export function fitsSql(user: string, incoming: string): string {
  return `${USED(user)} + ${incoming} <= ${LIMIT(user)}`
}
export async function storageOf(env: Env, userId: string): Promise<{ used: number; limit: number }> {
  const row = await env.DB.prepare(`select ${USED('?1')} as used, ${LIMIT('?1')} as "limit"`)
    .bind(userId)
    .first<{ used: number; limit: number }>()
  return { used: row?.used ?? 0, limit: row?.limit ?? QUOTA }
}
export async function fits(env: Env, userId: string, incoming: number, replacing = 0): Promise<boolean> {
  const { used, limit } = await storageOf(env, userId)
  return used - replacing + incoming <= limit
}
