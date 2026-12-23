import { type Env, heldUnder, SIGNED_IN_ME } from '../../../sync-server/src/api'
import type { SpaceRole, Typing } from '@orden/online'

export interface Reached {
  who: string
  term: string
  guest: boolean
  role: SpaceRole | null
  owns: boolean
  machine: string
  session: string
  owner: string
  typing: Typing
}
const reach = (pairs: string, on = '') => `with ${pairs}
select p.who as who, p.term as term, p.guest as guest,
       case when sp.user_id = p.who and p.guest = 0 then 'owner'
            when 'write' in (coalesce(ms.role, ''), coalesce(mi.role, ''), coalesce(gi.role, '')) then 'write'
            when coalesce(ms.role, mi.role, gi.role) is not null then 'read'
            else null end as role,
       (t.user_id = p.who and p.guest = 0) as owns,
       coalesce(n.deleted, 1) as deleted,
       t.machine as machine, t.session as session, t.user_id as owner, t.typing as typing
  from pairs p
  join term_sessions t on (t.term = p.term and t.term <> t.session
                           or (t.session = p.term and t.user_id = p.who and p.guest = 0))
                      and t.ended_at is null ${on}
  left join notes n on n.id = t.term and t.term <> t.session
  left join spaces sp on sp.id = n.space_id and sp.deleted = 0
  left join users u on u.id = p.who and p.guest = 0
  left join space_members ms on ms.space_id = sp.id and ms.email = u.email and ms.item = ''
  left join space_members mi on ${heldUnder('mi', false, 'u.email', 'sp.id', 'n.id')}
  left join guest_members gi on p.guest = 1 and ${heldUnder('gi', true, 'p.who', 'sp.id', 'n.id')}`
export const DOOR = reach(
  `${SIGNED_IN_ME},
pairs as (select coalesce(user_id, guest_id) as who, ?3 as term, (guest_id is not null) as guest from me)`,
)
const AGAIN = reach(
  `pairs as (
  select json_extract(value, '$.who') as who, json_extract(value, '$.term') as term,
         json_extract(value, '$.guest') as guest
    from json_each(?1)
)`,
  'and t.machine = ?2',
)
export interface Row {
  who: string
  term: string
  guest: number
  role: string | null
  owns: number
  deleted: number
  machine: string
  session: string
  owner: string
  typing: string
}
export function reachedOf(row: Row): Reached | null {
  const owns = row.owns === 1
  const role = row.role === 'owner' || row.role === 'write' || row.role === 'read' ? row.role : null
  if (!owns && (role === null || row.deleted !== 0)) return null
  return {
    who: row.who,
    term: row.term,
    guest: row.guest === 1,
    role,
    owns,
    machine: row.machine,
    session: row.session,
    owner: row.owner,
    typing: row.typing === 'writers' ? 'writers' : 'owner',
  }
}
export async function reachAgain(
  env: Env,
  machine: string,
  pairs: readonly { who: string; term: string; guest: boolean }[],
): Promise<Reached[]> {
  if (!pairs.length) return []
  const given = JSON.stringify(pairs.map((one) => ({ ...one, guest: one.guest ? 1 : 0 })))
  const { results } = await env.DB.prepare(AGAIN).bind(given, machine).all<Row>()
  return results.flatMap((row) => reachedOf(row) ?? [])
}
