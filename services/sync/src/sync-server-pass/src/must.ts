import type { Role } from '@orden/pass/types'
import type { Context } from 'hono'
import { type App, type Basis, whileStands } from '../../sync-server/src/api'
import { holdsSql, rotated, vaultFor } from './access'
import { CHANGING, STALE } from './refusals'
import { type VaultDb, vaultRowOf } from './rows'
import { bump } from './seq'

export interface Must extends Basis {
  readonly otherwise: () => Response | Promise<Response>
}
export const must = (otherwise: Must['otherwise'], sql: string, ...values: Basis['values']): Must => ({
  sql,
  values,
  otherwise,
})
export const refusing =
  (context: Context<App>, error: string, status: 404 | 409 = 409): Must['otherwise'] =>
  () =>
    context.json({ error }, status)
export const changing = (context: Context<App>): Response => context.json({ error: CHANGING }, 503)
const inVault =
  (context: Context<App>, id: string, wanted: Role, say: (held: VaultDb) => Response): Must['otherwise'] =>
  async () => {
    const held = await vaultFor(context, id, wanted)
    return held instanceof Response ? held : say(held)
  }
type Musts = readonly [Must, ...Must[]]
export async function refused(context: Context<App>, musts: Musts): Promise<Response | null> {
  const stands = await context.env.DB.prepare(
    `select ${musts.map(({ sql }, at) => `(${sql}) as m${String(at)}`).join(', ')}`,
  )
    .bind(...musts.flatMap(({ values }) => values))
    .first<Record<string, number | null>>()
  const broken = musts.find((_, at) => !stands?.[`m${String(at)}`])
  return broken ? await broken.otherwise() : null
}
export async function written(
  context: Context<App>,
  musts: Musts,
  writes: readonly D1PreparedStatement[],
): Promise<D1Result[] | Response> {
  const done = await whileStands(context.env, musts, [bump(context.env.DB), ...writes])
  return done ? done.slice(1) : ((await refused(context, musts)) ?? changing(context))
}
export const holds = (context: Context<App>, id: string, wanted: Role): Must =>
  must(
    inVault(context, id, wanted, () => changing(context)),
    holdsSql('?', '?', wanted),
    id,
    context.get('user').email,
  )
export const atKey = (context: Context<App>, id: string, keyVersion: number): Must =>
  must(
    inVault(context, id, 'viewer', (held) => rotated(context, held)),
    'exists (select 1 from pass_vaults where id = ? and key_version = ?)',
    id,
    keyVersion,
  )
export const atRev = (context: Context<App>, id: string, rev: number, keyVersion: number | null = null): Must =>
  must(
    inVault(context, id, 'viewer', (held) =>
      context.json({ error: STALE, current: vaultRowOf(held, context.get('user').id) }, 409),
    ),
    'exists (select 1 from pass_vaults where id = ? and rev = ? and key_version = coalesce(?, key_version))',
    id,
    rev,
    keyVersion,
  )
export const UNSEEN = `select id from (select id, rev from pass_items where vault_id = ? and deleted_at is null
                                       except select key, value from json_each(?))`
export const WAITING = "state in ('pending', 'confirm')"
export const memberIs = (which: string): string =>
  `exists (select 1 from pass_members where vault_id = ? and email = ? and ${which})`
