import { now } from './crypto'
import { type Basis, basis } from './stands'
import type { Env } from './types'

export function cacheRow(env: Env, scope: string, key: string, value: string, lasts: number): D1PreparedStatement {
  return env.DB.prepare('insert or replace into cached (scope, key, value, until) values (?, ?, ?, ?)').bind(
    scope,
    key,
    value,
    now() + lasts,
  )
}
export const cachedStands = (scope: string, key: string, value: string): Basis =>
  basis(
    'exists (select 1 from cached where scope = ? and key = ? and value = ? and until > ?)',
    scope,
    key,
    value,
    now(),
  )
export async function cachedValue(env: Env, scope: string, key: string): Promise<string | null> {
  const row = await env.DB.prepare('select value from cached where scope = ? and key = ? and until > ?')
    .bind(scope, key, now())
    .first<{ value: string }>()
  return row?.value ?? null
}
