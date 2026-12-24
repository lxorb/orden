import {
  amend,
  forget,
  holdIfFree,
  invoke,
  isNumber,
  isRecord,
  isString,
  log,
  mustRead,
  recordOf,
  spaceOf,
  stored,
  storedKinds,
  storedText,
} from '../../platform/src/api'
import { goesFromDevice, type Here, LOCKED_VERSIONS, type Rule, whatGoes } from './databases'
import { whole } from './held-database'
import { owed } from './owed'

const { folder, named, crossing } = LOCKED_VERSIONS
export function existing(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}
const asked = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve) => {
    request.onsuccess = () => resolve(request.result)
  })
function placeOf(path: string): string | null {
  if (path.startsWith(`${folder}/`)) return folder + spaceOf(path.slice(folder.length))
  return path.startsWith('/') && !path.startsWith('/.') ? spaceOf(path) : null
}
async function placesHere(): Promise<(string | null)[]> {
  const [spaces, trash] = await Promise.all([invoke<{ path: string }[]>('list_spaces'), mustRead('list_trash')])
  const here = [...spaces.map((one) => one.path), ...(trash ?? []).map((one) => spaceOf(one.from))]
  const locked = Object.entries(recordOf(stored(named), isString))
  const kept = locked.filter(([name]) => here.includes(name.split('\n')[0] ?? '')).map(([, at]) => at)
  const moving = Object.values(recordOf(stored(crossing), isRecord)).flatMap(({ versions }) =>
    Object.entries(recordOf(versions, isString)).flat().map(placeOf),
  )
  return [...here, ...kept, ...moving]
}
function sifted(value: unknown, goes: (path: string) => boolean): unknown {
  const gone = (name: unknown) => isString(name) && goes(name.replace(/^(?:note|\d+:\w+):|\|.*/gs, ''))
  if (Array.isArray(value)) {
    return value.filter(
      (one: unknown) => !gone(isRecord(one) ? (one.root ?? one.path) : Array.isArray(one) ? one[0] : one),
    )
  }
  if (!isRecord(value)) return value
  if (gone(value.path)) return undefined
  return Object.fromEntries(Object.entries(value).filter(([key]) => !gone(key)))
}
const byPath = (rows: IDBObjectStore) => (rows.indexNames.contains('notePath') ? rows.index('notePath') : rows)
function findPlaces(rows: IDBObjectStore, found: Set<string>) {
  const paths = byPath(rows).openKeyCursor()
  paths.onsuccess = () => {
    const at = paths.result
    if (!at || !isString(at.key)) return
    const place = placeOf(at.key)
    if (place !== null) found.add(place)
    at.continue(`${place ?? spaceOf(at.key)}0`)
  }
}
function dropPlace(rows: IDBObjectStore, place: string, last: IDBValidKey) {
  for (const range of [IDBKeyRange.only(place), IDBKeyRange.bound(`${place}/`, `${place}0`, false, true)]) {
    const paths = byPath(rows).openKeyCursor(range)
    paths.onsuccess = () => {
      const at = paths.result
      if (!at) return
      if (indexedDB.cmp(at.primaryKey, last) <= 0) rows.delete(at.primaryKey)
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
async function owesSync(change: IDBTransaction): Promise<boolean> {
  const [ops, held] = [change.objectStore('outbox'), change.objectStore('held')]
  if ((await asked(ops.count())) || (await asked(held.count()))) return true
  return new Promise((resolve) => {
    const docs = change.objectStore('docs').openCursor()
    docs.onsuccess = () => {
      const at = docs.result
      if (!at) resolve(false)
      else if (isRecord(at.value) && isNumber(at.value.pending_at)) resolve(true)
      else at.continue()
    }
  })
}
type Work = (change: IDBTransaction, stores: readonly string[], rule: Rule) => void | Promise<void>
async function inside(name: string, now: () => Rule, mode: IDBTransactionMode, work: Work): Promise<void> {
  const db = await existing(name)
  if (!db) return
  try {
    const rule = now()
    const stores = Object.keys(rule).filter((store) => rule[store] !== 'stays' && db.objectStoreNames.contains(store))
    if (!stores.length) return
    const change = db.transaction(stores, mode)
    await whole(change, () => work(change, stores, rule))
  } finally {
    db.close()
  }
}
class Walk {
  done = true
  private readonly found = new Set<string>()
  private readonly last = new Map<string, IDBValidKey>()
  private gone: readonly string[] = []
  private readonly left = stored('orden:left-behind')
  constructor(private readonly asks: () => Here | undefined) {}
  private here(): Here | undefined {
    const here = this.asks()
    if (!here) this.done = false
    return here
  }
  private readonly now = (name: string) => () => whatGoes(name, this.here(), this.left)
  private async tried(name: string, work: () => Promise<unknown>): Promise<void> {
    await work().catch((error: unknown) => {
      this.done = false
      log('warn', `${name}: what an account left stays until the next start: ${String(error)}`)
    })
  }
  async find(names: readonly string[], keys: readonly string[]): Promise<void> {
    const now = this.here()
    if (!now || !goesFromDevice(now, this.left)) return
    for (const name of names) {
      if (!Object.values(this.now(name)()).includes('spaceless')) continue
      await this.tried(name, () =>
        inside(name, this.now(name), 'readonly', async (change, stores) => {
          for (const store of stores) {
            const rows = change.objectStore(store)
            findPlaces(rows, this.found)
            const last = await asked(rows.openKeyCursor(null, 'prev'))
            if (last) this.last.set(`${name}/${store}`, last.primaryKey)
          }
        }),
      )
    }
    const note = (path: string) => {
      const place = placeOf(path)
      if (place !== null) this.found.add(place)
      return false
    }
    for (const key of keys) sifted(stored(key), note)
    if (!this.found.size) return
    await this.tried('spaces', async () => {
      const here = await placesHere()
      this.gone = [...this.found].filter((place) => !here.includes(place))
    })
  }
  letGo(name: string): Promise<void> {
    const drop = () =>
      inside(name, this.now(name), 'readwrite', async (change, stores, rule) => {
        if (stores.some((store) => rule[store] === 'settled') && (await owesSync(change))) return
        for (const store of stores) {
          const rows = change.objectStore(store)
          const last = this.last.get(`${name}/${store}`)
          if (rule[store] === 'sent') dropSent(rows)
          else if (rule[store] !== 'spaceless') rows.clear()
          else if (last !== undefined) for (const place of this.gone) dropPlace(rows, place, last)
        }
      })
    return this.tried(name, async () => {
      const rule = this.now(name)()
      if (!Object.keys(rule).length) return
      if (!Object.values(rule).includes('settled')) return drop()
      const free = await holdIfFree(name)
      if (!free) return
      try {
        const [, owner = ''] = name.split(/:(.*)/s)
        if (!(await owed('sync').of(owner)).length) await drop()
      } finally {
        free()
      }
    })
  }
  letKeysGo({ KEYS }: Awaited<ReturnType<typeof storedKinds>>): void {
    const here = this.here()
    if (!here) return
    const nobody = here.account === null && storedText('orden:session') === null
    const device = goesFromDevice(here, this.left)
    const goes = (path: string) => this.gone.includes(placeOf(path) ?? '')
    for (const key of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
      if (storedText(key) === null) continue
      const rule = KEYS[key]
      if (rule === 'cleared' && nobody) forget(key)
      else if (rule === 'whose' && !here.owners.includes(recordOf(stored(key), isString).who ?? '')) forget(key)
      else if (rule === 'spaceless' && device) amend(key, (was) => sifted(was(), goes))
    }
  }
  over(): void {
    if (this.done) amend('orden:left-behind', (was) => (was() === this.left ? undefined : was()))
  }
}
export async function keepOnlyOwed(here: () => Here | undefined): Promise<void> {
  const walk = new Walk(here)
  const [listed, kinds] = await Promise.all([indexedDB.databases(), storedKinds()])
  const names = listed.map(({ name = '' }) => name)
  await walk.find(
    names,
    Object.entries(kinds.KEYS).flatMap(([key, goes]) => (goes === 'spaceless' ? [key] : [])),
  )
  walk.letKeysGo(kinds)
  for (const name of names) await walk.letGo(name)
  walk.over()
}
