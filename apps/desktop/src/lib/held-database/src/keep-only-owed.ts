import { invoke, isRecord, isString, log, mustRead, recordOf, spaceOf, stored } from '../../platform/src/api'
import { type Goes, LOCKED_VERSIONS, type Rule, whatGoes } from './databases'
import { whole } from './held-database'

const { folder, named, crossing } = LOCKED_VERSIONS
export function existing(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}
const placeOf = (path: string) =>
  path.startsWith(`${folder}/`) ? folder + spaceOf(path.slice(folder.length)) : spaceOf(path)
async function placesHere(): Promise<string[]> {
  const [spaces, trash] = await Promise.all([invoke<{ path: string }[]>('list_spaces'), mustRead('list_trash')])
  const here = [...spaces.map((one) => one.path), ...(trash ?? []).map((one) => spaceOf(one.from))]
  const locked = Object.entries(recordOf(stored(named), isString))
  const kept = locked.filter(([name]) => here.includes(name.split('\n')[0] ?? '')).map(([, at]) => at)
  const moving = Object.values(recordOf(stored(crossing), isRecord)).flatMap(({ versions }) =>
    Object.entries(recordOf(versions, isString)).flat().map(placeOf),
  )
  return [...here, ...kept, ...moving]
}
const byPath = (rows: IDBObjectStore) => (rows.indexNames.contains('notePath') ? rows.index('notePath') : rows)
function findPlaces(rows: IDBObjectStore, found: Set<string>) {
  const paths = byPath(rows).openKeyCursor()
  paths.onsuccess = () => {
    const at = paths.result
    if (!at || !isString(at.key)) return
    const place = placeOf(at.key)
    if (!place.startsWith('/.') || place.startsWith(`${folder}/`)) found.add(place)
    at.continue(`${place}0`)
  }
}
function dropPlace(rows: IDBObjectStore, place: string) {
  for (const range of [IDBKeyRange.only(place), IDBKeyRange.bound(`${place}/`, `${place}0`, false, true)]) {
    const paths = byPath(rows).openKeyCursor(range)
    paths.onsuccess = () => {
      const at = paths.result
      if (!at) return
      rows.delete(at.primaryKey)
      at.continue()
    }
  }
}
function dropSent(rows: IDBObjectStore) {
  const all = rows.openCursor()
  all.onsuccess = () => {
    const at = all.result
    if (!at) return
    const dirty = isRecord(at.value) && at.value.dirty
    if (!(Array.isArray(dirty) ? dirty.length : dirty)) at.delete()
    at.continue()
  }
}
type Work = (rows: IDBObjectStore, goes: Goes | undefined) => void
async function inside(name: string, now: () => Rule, mode: IDBTransactionMode, work: Work): Promise<void> {
  const db = await existing(name)
  if (!db) return
  try {
    const rule = now()
    const stores = Object.keys(rule).filter((store) => db.objectStoreNames.contains(store))
    if (!stores.length) return
    const change = db.transaction(stores, mode)
    await whole(change, () => {
      for (const store of stores) work(change.objectStore(store), rule[store])
    })
  } finally {
    db.close()
  }
}
async function letGo(name: string, now: () => Rule): Promise<void> {
  if (!Object.keys(now()).length) return
  const gone = new Set<string>()
  if (Object.values(now()).includes('spaceless')) {
    await inside(name, now, 'readonly', (rows) => findPlaces(rows, gone))
    for (const place of await placesHere()) gone.delete(place)
  }
  await inside(name, now, 'readwrite', (rows, goes) => {
    if (goes === 'spaceless') for (const place of gone) dropPlace(rows, place)
    else if (goes === 'sent') dropSent(rows)
    else rows.clear()
  })
}
export async function keepOnlyOwed(here: () => string | null | undefined): Promise<void> {
  for (const { name = '' } of await indexedDB.databases()) {
    await letGo(name, () => whatGoes(name, here())).catch((error: unknown) =>
      log('warn', `${name}: what an account left stays until the next start: ${String(error)}`),
    )
  }
}
