import type { Env } from './types'

export const MOST_BOUND = 100
const AT_A_TIME = 80
export function chunks<T>(all: readonly T[], size = AT_A_TIME): T[][] {
  const pieces: T[][] = []
  for (let at = 0; at < all.length; at += size) pieces.push(all.slice(at, at + size))
  return pieces
}
export type People = readonly string[] | 'everyone'
export const named = (people: People): string | null => (people === 'everyone' ? null : JSON.stringify(people))
export const isOneOf = (who: string, people: string): string =>
  `(${people} is null or ${who} in (select value from json_each(${people})))`
export async function among<T>(
  env: Env,
  list: readonly (string | number)[],
  sql: string,
  ...bound: unknown[]
): Promise<T[]> {
  if (!list.length) return []
  const { results } = await env.DB.prepare(sql)
    .bind(JSON.stringify(list), ...bound)
    .all<T>()
  return results
}
export function places(many: number): string {
  return Array.from({ length: many }, () => '?').join(', ')
}
