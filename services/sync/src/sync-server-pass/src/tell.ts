import type { Context } from 'hono'
import { type App, type Env, tellHubs } from '../../sync-server/src/api'
import { DEVICE } from '../../sync-server-engine/src/api'

export async function membersOf(env: Env, vault: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `select distinct user_id from pass_members
      where vault_id = ? and user_id is not null and state <> 'removed'`,
  )
    .bind(vault)
    .all<{ user_id: string }>()
  return results.map((one) => one.user_id)
}
export async function tell(context: Context<App>, others: readonly string[] = []): Promise<void> {
  const from = context.req.query('from') ?? ''
  await tellHubs(context.env, [...new Set([...others, context.get('user').id])], 'pass', {
    'x-orden-from': DEVICE.test(from) ? from : '',
  }).catch(() => undefined)
}
export async function tellVault(context: Context<App>, vault: string, also: readonly string[] = []): Promise<void> {
  await tell(context, [...(await membersOf(context.env, vault)), ...also])
}
