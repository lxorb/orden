import type { Env } from './types'
import { under } from './under'

export function arrived(at: string): string {
  return `joined_at = coalesce(space_members.joined_at, ${at})`
}
export const seatFor = (space: string, item: string, email: string, role: string): string =>
  `from space_members seat where seat.space_id = ${space} and seat.email = ${email}
     and (seat.item = ${item}
          or ${role} in ('read', seat.role) and (seat.item = '' or ${under(space, 'seat.item', item)}))`
export function answered(env: Env, which: string, ...of: readonly string[]): D1PreparedStatement {
  return env.DB.prepare(
    `delete from space_requests as asked
      where ${which} and exists (select 1 ${seatFor('asked.space_id', 'asked.item', 'asked.email', 'asked.role')})`,
  ).bind(...of)
}
