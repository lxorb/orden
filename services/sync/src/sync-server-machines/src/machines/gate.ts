import type { Env } from '../../../sync-server/src/api'
import { budgetLeft } from './budget'
import { hetznerMissing } from './hetzner-host'
import { DevHost } from './host'
import type { Refusal } from '@orden/online/wire'
import { type Service, serviceOf } from './service'

export async function whyNotWake(env: Env, userId: string, at: number, known?: Service): Promise<Refusal | null> {
  const service = known ?? (await serviceOf(env))
  if (!service.on) return 'off'
  const row = await env.DB.prepare(
    `select u.online as online, m.held as held, m.server_id as server
       from users u left join machines m on m.user_id = u.id where u.id = ?`,
  )
    .bind(userId)
    .first<{ online: number; held: string | null; server: number | null }>()
  if (row?.online !== 1) return 'list'
  if (row.held) return 'flag'
  if (hetznerMissing(env).length && !DevHost.of(env)) return 'off'
  if (row.server !== null) return null
  return (await budgetLeft(env, service.ceiling, at)) <= 0 ? 'budget' : null
}
