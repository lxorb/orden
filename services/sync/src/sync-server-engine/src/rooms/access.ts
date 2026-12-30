import { type Env, heldUnder, keptFrom, type Role, SIGNED_IN_ME } from '../../../sync-server/src/api'
import { boundDevice } from '../hub/devices'
import { padIn } from '../spaces/pad-id'

const REACHED = `with ${SIGNED_IN_ME},
reached as (
  select n.space_id as space_id, n.path as path, n.epoch as epoch, n.kind as kind, n.deleted as gone,
         case when sp.deleted = 1 or ${keptFrom('n', 'coalesce(me.user_id, me.guest_id)')} then null
              when sp.user_id = me.user_id then 'owner'
              when ${padIn('sp.id')} then null
              when 'write' in (coalesce(ms.role, ''), coalesce(mi.role, ''), coalesce(gi.role, '')) then 'write'
              when ms.role is not null or mi.role is not null or gi.role is not null then 'read'
              end as role,
         case when sp.user_id = me.user_id or ms.role = 'write' or (gi.item = '' and gi.role = 'write')
              then 1 else 0 end as whole
    from me
    join notes n on n.id = ?3
    join spaces sp on sp.id = n.space_id
    left join space_members ms on ms.space_id = sp.id and ms.email = me.email and ms.item = ''
    left join space_members mi on ${heldUnder('mi', false, 'me.email', 'sp.id', 'n.id')}
    left join guest_members gi on ${heldUnder('gi', true, 'me.guest_id', 'sp.id', 'n.id')}
)`
interface Knock {
  who: string
  guest: string | null
  email: string | null
  bound: string | null
  space_id: string | null
  path: string | null
  epoch: number | null
  kind: string | null
  role: Role | null
  whole: number | null
}
export async function knockOf(env: Env, noteId: string, login: string, device: string): Promise<Knock | null> {
  return await env.DB.prepare(
    `${REACHED}
     select coalesce(me.user_id, me.guest_id) as who, me.guest_id as guest, me.email as email,
            ${boundDevice('me.session_id', 'me.user_id', '?4')} as bound, reached.*
       from me left join reached on reached.gone = 0 and reached.role is not null`,
  )
    .bind(login, Date.now(), noteId, device)
    .first<Knock>()
}
export type Access = 'write' | 'read' | 'none'
export async function accessOf(env: Env, noteId: string, logins: readonly string[]): Promise<Map<string, Access>> {
  const at = Date.now()
  const found = new Map<string, Access>()
  await Promise.all(
    [...new Set(logins)].map(async (login) => {
      const row = await env.DB.prepare(`${REACHED} select role from reached`)
        .bind(login, at, noteId)
        .first<{ role: Role | null }>()
      if (row) found.set(login, row.role === 'owner' ? 'write' : (row.role ?? 'none'))
    }),
  )
  return found
}
