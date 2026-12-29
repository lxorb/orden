import type { Env } from './types'

const NOT_RUN = /SQLITE_BUSY|database is locked|D1 DB is overloaded/i
const PASSING =
  /Network connection lost|storage caused object to be reset|reset because its code was updated|D1_ERROR: internal error/i
const PAUSES = [20, 80, 300]
const READS = /^\s*(select|with|pragma)\b/i
const WRITES = /\b(insert|update|delete|replace|create|drop|alter)\b/i
const ANSWERS = new Set<PropertyKey>(['first', 'all', 'raw', 'run'])
const unwrapped = new WeakMap<object, D1PreparedStatement>()
export function wait(ms: number): Promise<void> {
  return new Promise((settle) => setTimeout(settle, ms))
}
function said(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error ? `${error.message} ${error.cause.message}` : error.message
}
function tryAgain(error: unknown, reads: boolean): boolean {
  const words = said(error)
  return NOT_RUN.test(words) || (reads && PASSING.test(words))
}
async function steadily<T>(work: () => Promise<T>, reads: boolean): Promise<T> {
  for (let at = 0; ; at += 1) {
    try {
      return await work()
    } catch (error) {
      const pause = PAUSES[at]
      if (pause === undefined || !tryAgain(error, reads)) throw error
      await wait(pause * (1 + Math.random()))
    }
  }
}
function steadyStatement(statement: D1PreparedStatement, sql: string): D1PreparedStatement {
  const reads = READS.test(sql) && !WRITES.test(sql)
  const held = new Proxy(statement, {
    get(target, key) {
      if (key === 'bind') {
        return (...values: unknown[]) => steadyStatement(target.bind(...values), sql)
      }
      const value: unknown = Reflect.get(target, key, target)
      if (!ANSWERS.has(key) || typeof value !== 'function') {
        return typeof value === 'function' ? (value as (...values: unknown[]) => unknown).bind(target) : value
      }
      const answer = value as (...values: unknown[]) => Promise<unknown>
      return (...values: unknown[]) => steadily(() => answer.apply(target, values), reads)
    },
  })
  unwrapped.set(held, statement)
  return held
}
const steadied = new WeakMap<D1Database, D1Database>()
const steadyOnes = new WeakSet<D1Database>()
export function steadyDb(db: D1Database): D1Database {
  if (steadyOnes.has(db)) return db
  const had = steadied.get(db)
  if (had) return had
  const held = new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') {
        return (sql: string) => steadyStatement(target.prepare(sql), sql)
      }
      if (key === 'batch') {
        return (statements: D1PreparedStatement[]) =>
          steadily(() => target.batch(statements.map((one) => unwrapped.get(one) ?? one)), false)
      }
      const value: unknown = Reflect.get(target, key, target)
      return typeof value === 'function' ? (value as (...values: unknown[]) => unknown).bind(target) : value
    },
  })
  steadied.set(db, held)
  steadyOnes.add(held)
  return held
}
function notesOf(env: Env): R2Bucket {
  if (env.NOTES_HOME !== 'eu') return env.NOTES
  if (!env.NOTES_EU) throw new Error('NOTES_HOME is eu, but no NOTES_EU bucket is bound')
  return env.NOTES_EU
}
export function steadyEnv(env: Env, later: Env['LATER']): Env {
  return new Proxy(env, {
    get(target, key) {
      if (key === 'NOTES') return notesOf(target)
      if (key === 'LATER') return later
      const value: unknown = Reflect.get(target, key, target)
      return key === 'DB' && typeof value === 'object' && value !== null ? steadyDb(value as D1Database) : value
    },
  })
}
