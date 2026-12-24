import type { Env } from './types'

export interface Basis {
  readonly sql: string
  readonly values: readonly (string | number | null)[]
}
export const basis = (sql: string, ...values: Basis['values']): Basis => ({ sql, values })
const GONE = 'malformed JSON'
export async function whileStands(
  env: Env,
  on: readonly [Basis, ...Basis[]],
  statements: readonly D1PreparedStatement[],
): Promise<D1Result[] | null> {
  const stands = env.DB.prepare(
    `select json(case when ${on.map((one) => `(${one.sql})`).join(' and ')} then '1' else 'gone' end)`,
  ).bind(...on.flatMap((one) => one.values))
  try {
    return (await env.DB.batch([stands, ...statements])).slice(1)
  } catch (error) {
    if (String(error).includes(GONE)) return null
    throw error
  }
}
