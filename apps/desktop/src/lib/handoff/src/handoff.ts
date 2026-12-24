import { carryKeys, keep, type StoredKey, storedText } from '../../platform/src/api'
import { type DatabaseDump, dump, opened, versionsHere } from './database-dump'
import { FORMER_DATABASE } from './former-database'

export const WEB: string = import.meta.env.VITE_ORDEN_WEB ?? 'https://app.orden.so'
export const LEGACY_WEBS: readonly string[] = (
  import.meta.env.VITE_ORDEN_LEGACY_WEB ?? 'https://orden.so,https://nibeditor.com'
)
  .split(',')
  .map((one) => one.trim())
  .filter((one) => one !== '' && one !== WEB)
export const HANDOFF_PATH = '/handoff'
const KIND = 'orden-handoff'
const NOTES = ['orden', FORMER_DATABASE]
export interface Handoff {
  kind: typeof KIND
  databases: DatabaseDump[]
  local: [string, string][]
}
export function isHandoff(value: unknown): value is Handoff {
  if (typeof value !== 'object' || value === null) return false
  const said = value as Partial<Handoff>
  return said.kind === KIND && Array.isArray(said.databases) && Array.isArray(said.local)
}
export function isEmpty(handoff: Handoff): boolean {
  return (
    handoff.local.length === 0 &&
    handoff.databases.every((database) => database.stores.every((store) => store.keys.length === 0))
  )
}
export async function pack(): Promise<Handoff> {
  const names = [...(await versionsHere()).keys()]
  const databases: DatabaseDump[] = []
  for (const name of names.length > 0 ? names : NOTES) {
    const one = await dump(name)
    if (one) databases.push(one)
  }
  const local: [string, string][] = []
  for (let at = 0; at < localStorage.length; at++) {
    const key = localStorage.key(at)
    const value = key === null ? null : storedText(key)
    if (key !== null && value !== null) local.push([key, value])
  }
  return { kind: KIND, databases, local }
}
const LISTING = 'stats'
interface Listed {
  path: string
  modified: number
  created?: number
  content?: string
  data?: string
}
function listingOf(row: Listed) {
  const size = (row.content ?? row.data ?? '').length
  return { path: row.path, modified: row.modified, created: row.created ?? row.modified, size }
}
async function restore(database: DatabaseDump, version: number): Promise<void> {
  const db = opened(database.name, version, database)
  try {
    const { stores: there } = await db.shape()
    const stores = database.stores.filter((store) => there.includes(store.name))
    if (stores.length === 0) return
    const names = stores.map((store) => store.name)
    const lists = NOTES.includes(database.name) && there.includes(LISTING) && !names.includes(LISTING)
    await db.within(lists ? [...names, LISTING] : names, 'readwrite', (...all) => {
      stores.forEach((shape, at) => {
        const store = all[at]
        store?.clear()
        shape.values.forEach((value, at) => {
          if (shape.keyPath === null) store?.put(value, shape.keys[at])
          else store?.put(value)
        })
      })
      const stats = lists ? all.at(-1) : undefined
      stats?.clear()
      for (const shape of stores) {
        if (shape.name !== 'files' && shape.name !== 'assets') continue
        for (const value of shape.values) stats?.put(listingOf(value as Listed))
      }
    })
  } finally {
    db.close()
  }
}
export async function unpack(handoff: Handoff): Promise<void> {
  const versions = await versionsHere()
  for (const database of handoff.databases) {
    await restore(database, Math.max(database.version, versions.get(database.name) ?? 1))
  }
  for (const [key, value] of handoff.local) {
    if (!keep(key as StoredKey, value)) throw new Error('this browser keeps no more site data')
  }
  carryKeys(localStorage)
}
