import { type DatabaseDump, dump, FORMER_DATABASE, formerDatabase, opened } from '../../../handoff/src/api'
import { asked, databasesHere, dropDatabase, existingDatabase, type Steps } from '../../../held-database/src/api'
import { log } from '../../../platform/src/api'

export { formerDatabase }
export const FORMER_NAME = FORMER_DATABASE
export const carriedName = (to: string): Promise<string> => databaseName(formerDatabase(to), to)
export async function carrySyncStores(): Promise<void> {
  for (const name of (await databasesHere()).keys())
    if (name.startsWith(`${FORMER_NAME}-sync:`)) await carriedName(name.replace(FORMER_NAME, 'orden'))
}
const ANSWERED_WITHIN = 400
const me = crypto.randomUUID()
type Heard = 'nobody' | 'older' | 'staying'
const named = new Map<string, Promise<string>>()
const staying = new Set<string>()
let answering: BroadcastChannel | null = null
function askedFormer(channel: string, from: string): Promise<Heard> {
  if (typeof BroadcastChannel !== 'function') return Promise.resolve('nobody')
  return new Promise((resolve) => {
    const line = new BroadcastChannel(channel)
    const done = (open: Heard) => {
      clearTimeout(timer)
      line.postMessage({ kind: 'bye', from: me })
      line.close()
      resolve(open)
    }
    const timer = setTimeout(() => done('nobody'), ANSWERED_WITHIN)
    line.onmessage = (event: MessageEvent<unknown>) => {
      const said = event.data as { kind?: unknown; from?: unknown; stays?: unknown } | null
      if (said?.kind === 'hello' || said?.kind === 'bye') return
      if (typeof said?.from !== 'string' || said.from === me) return
      if (!Array.isArray(said.stays)) done('older')
      else if (said.stays.includes(from)) done('staying')
    }
    line.postMessage({ kind: 'hello', from: me })
  })
}
export function databaseName(from: string, to: string, former = FORMER_NAME): Promise<string> {
  const known = named.get(from)
  if (known) return known
  const name = nameNow(from, to, former)
  named.set(from, name)
  name.catch(() => named.delete(from))
  return name
}
async function nameNow(from: string, to: string, former: string): Promise<string> {
  if (from === to || typeof indexedDB === 'undefined') return to
  if (!(await isHere(from))) return to
  const channel = `${former}:windows`
  const heard = await askedFormer(channel, from)
  if (heard !== 'nobody') {
    if (heard === 'older' && (await isHere(to))) return to
    answerAs(channel, from)
    return from
  }
  const inUse = () => askedFormer(channel, from).then((now) => now !== 'nobody')
  try {
    await carryDatabase(from, to, inUse)
    return to
  } catch (error) {
    log('warn', `orden: could not carry the database ${from} to ${to}, so ${from} stays in use: ${String(error)}`)
  }
  answerAs(channel, from)
  return from
}
function answerAs(channel: string, from: string): void {
  staying.add(from)
  if (answering || typeof BroadcastChannel !== 'function') return
  const line = new BroadcastChannel(channel)
  answering = line
  line.onmessage = (event: MessageEvent<unknown>) => {
    const said = event.data as { kind?: unknown; from?: unknown } | null
    if (said?.kind === 'hello' && said.from !== me) {
      line.postMessage({ kind: 'here', from: me, stays: [...staying] })
    }
  }
}
async function isHere(name: string): Promise<boolean> {
  const db = await existingDatabase(name)
  db?.close()
  return db !== null
}
export async function carryDatabase(
  from: string,
  to: string,
  inUse: () => Promise<boolean> = () => Promise.resolve(false),
): Promise<void> {
  if (from === to || typeof indexedDB === 'undefined') return
  const old = await dump(from)
  if (!old) return
  await merged(old, to)
  if (await inUse()) return
  await new Promise<void>((done) => void dropDatabase(from, done).then(done, done))
}
async function merged(old: DatabaseDump, to: string): Promise<void> {
  const full = old.stores.filter((store) => store.keys.length)
  if (!full.length) return
  const there = await existingDatabase(to)
  const version = Math.max(old.version, (await there?.shape())?.version ?? 1)
  there?.close()
  const db = opened(to, version, old)
  try {
    await db.within(
      full.map((store) => store.name),
      'readwrite',
      function* (...all) {
        for (const store of all) {
          const shape = full.find((one) => one.name === store.name)
          for (const [at, key] of shape?.keys.entries() ?? []) {
            const value = shape?.values[at]
            const held: unknown = yield* asked(store.get(key))
            if (held === undefined) {
              if (store.keyPath === null) store.put(value, key)
              else store.put(value)
            } else if (store.autoIncrement && !sameRow(held, value)) {
              yield* keptBeside(store, withoutKey(value, store.keyPath))
            } else if (store.keyPath !== null && changedLater(value, held)) {
              store.put(value)
            }
          }
        }
      },
    )
  } finally {
    db.close()
  }
}
function* keptBeside(store: IDBObjectStore, row: unknown): Steps<void> {
  const by = [...store.indexNames].map((name) => store.index(name)).find((one) => typeof one.keyPath === 'string')
  const near = by ? valueAt(row, by.keyPath as string) : undefined
  const beside: unknown[] = by && near !== undefined ? yield* asked(by.getAll(near as IDBValidKey)) : []
  if (!beside.some((one) => sameRow(withoutKey(one, store.keyPath), row))) store.put(row)
}
function valueAt(row: unknown, key: string): unknown {
  return typeof row === 'object' && row !== null ? (row as Record<string, unknown>)[key] : undefined
}
function changedLater(value: unknown, than: unknown): boolean {
  const at = modifiedOf(value)
  const other = modifiedOf(than)
  return at !== null && other !== null && at > other
}
function modifiedOf(row: unknown): number | null {
  if (typeof row !== 'object' || row === null) return null
  const modified = (row as { modified?: unknown }).modified
  return typeof modified === 'number' ? modified : null
}
function sameRow(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other)
}
function withoutKey(value: unknown, keyPath: string | string[] | null): unknown {
  if (typeof keyPath !== 'string' || typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== keyPath))
}
