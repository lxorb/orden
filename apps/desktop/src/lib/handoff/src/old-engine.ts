import { invoke, isRecord, keep, log, quietly } from '../../platform/src/api'
import { whole } from '../../held-database/src/api'
import { type DatabaseDump, opened } from './database-dump'

export const PASS_LEFT_BEHIND = 'orden:pass-left-behind'
const PASS = 'orden-pass'
interface Carried extends DatabaseDump {
  skipped: number
}
function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let at = 0; at < raw.length; at++) out[at] = raw.charCodeAt(at)
  return out
}
export function revived(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revived)
  if (!isRecord(value)) return value
  const kind = value.$orden
  if (kind === 'bytes' && typeof value.said === 'string') return bytesOf(value.said)
  if (kind === 'undefined') return undefined
  if (kind === 'date' && typeof value.said === 'number') return new Date(value.said)
  const out: Record<string, unknown> = {}
  for (const [key, one] of Object.entries(value)) out[key] = revived(one)
  return out
}
async function versionOf(name: string): Promise<number | null> {
  const listing = await indexedDB.databases().catch(quietly)
  return listing?.find((one) => one.name === name)?.version ?? null
}
export async function added(database: DatabaseDump): Promise<number> {
  const now = await versionOf(database.name)
  const db = await opened(database.name, Math.max(database.version, now ?? 1), database)
  try {
    const stores = database.stores.filter((store) => db.objectStoreNames.contains(store.name))
    if (stores.length === 0) return 0
    const writing = db.transaction(
      stores.map((store) => store.name),
      'readwrite',
    )
    return await whole(writing, () => {
      let refused = 0
      for (const shape of stores) {
        const store = writing.objectStore(shape.name)
        shape.values.forEach((value, at) => {
          try {
            const key = store.keyPath === null ? (revived(shape.keys[at]) as IDBValidKey) : undefined
            store.add(revived(value), key).onerror = (event) => {
              event.preventDefault()
              event.stopPropagation()
            }
          } catch (error: unknown) {
            quietly(error)
            refused++
          }
        })
      }
      return refused
    })
  } finally {
    db.close()
  }
}
export async function carryOldDatabases(): Promise<void> {
  const said = await invoke<string | null>('old_engine_databases')
  if (!said) return
  const databases = JSON.parse(said) as Carried[]
  for (const database of databases) {
    try {
      const skipped = database.skipped + (await added(database))
      if (skipped > 0) log('warn', `${skipped} records of ${database.name} did not come over from the old engine`)
      if (database.name === PASS && skipped > 0) keep(PASS_LEFT_BEHIND, '1')
    } catch (error) {
      log('warn', `${database.name} was not carried from the old engine: ${String(error)}`)
      if (database.name === PASS) keep(PASS_LEFT_BEHIND, '1')
    }
  }
  await invoke('old_engine_databases_carried')
}
