import type { Env } from './types'

export function arrived(at: string): string {
  return `joined_at = coalesce(space_members.joined_at, ${at})`
}
export function answered(env: Env, which: string, ...of: readonly string[]): D1PreparedStatement {
  return env.DB.prepare(
    `delete from space_requests where ${which} and exists (select 1 from space_members m
      where m.space_id = space_requests.space_id and m.item in ('', space_requests.item) and m.email = space_requests.email)`,
  ).bind(...of)
}
