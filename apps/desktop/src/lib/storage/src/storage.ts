import {
  counted,
  groupsIn,
  isOurs,
  keysCounted,
  lands,
  NEVER,
  next,
  type Older,
  type Owed,
  putsBack,
  type Row,
  rowIn,
  type Rows,
  sets,
  settles,
  TAKEN,
  taken,
} from './row'

const DATABASE = 'orden-kept'
const ROWS = 'rows'
const HEARD_WITHIN = 5_000
interface Keyed extends Row {
  readonly key: string
}
function inTable<Result>(
  mode: IDBTransactionMode,
  ask: (rows: IDBObjectStore) => readonly IDBRequest<Result>[],
  write: (rows: IDBObjectStore, answers: readonly Result[]) => void = () => undefined,
): Promise<readonly Result[]> {
  return new Promise((resolve, reject) => {
    const over = AbortSignal.timeout(HEARD_WITHIN)
    const unheard = () => reject(over.reason as DOMException)
    over.addEventListener('abort', unheard)
    const opening = indexedDB.open(DATABASE, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(ROWS, { keyPath: 'key' })
    opening.onerror = () => reject(opening.error ?? new Error(`${DATABASE} did not open`))
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction(ROWS, mode, { durability: 'strict' })
      const rows = tx.objectStore(ROWS)
      const asked = ask(rows)
      const answers = () => asked.map((one) => one.result)
      asked.at(-1)?.addEventListener('success', () => {
        if (over.aborted) {
          tx.abort()
          return
        }
        over.removeEventListener('abort', unheard)
        write(rows, answers())
      })
      tx.oncomplete = () => {
        db.close()
        resolve(answers())
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error ?? new Error(`${DATABASE} took the change back`))
      }
    }
  })
}
export class Recorded {
  readonly #onDisk = true
  static is(one: object): boolean {
    return #onDisk in one
  }
}
const get = (name: string) => localStorage.getItem(name)
function put(texts: ReturnType<typeof sets>): void {
  for (const [name, text] of texts)
    if (text === null) localStorage.removeItem(name)
    else localStorage.setItem(name, text)
}
const page = Math.random().toString(36).slice(2)
let groups = 0
const whole = new Set<string>()
const owed = new Map<string, Owed>()
let unseen = false
let refused: { error: unknown } | null = null
let told: (error: unknown) => void = () => undefined
export function whenRefused(tell: (error: unknown) => void): void {
  told = tell
  if (refused) tell(refused.error)
}
function refuse(error: unknown): void {
  refused = { error }
  told(error)
}
function own(rows: Rows): void {
  for (const [key, row] of rows) owed.set(key, { row, whence: 'said' })
  send()
}
export function keepTogether(texts: ReadonlyMap<string, string | null>): void {
  const rows = next(get, texts)
  const group = `${page}-${groups++}`
  put(sets(rows, group))
  if (rows.size > 1) whole.add(group)
  own(rows)
}
function send(): void {
  recorded().catch(refuse)
}
const say = (key: string, text: string) => keepTogether(new Map([[key, text]]))
function drop(key: string): void {
  if (get(key) === null) return
  const rows = next(get, new Map([[key, null]]))
  own(rows)
  put(sets(rows, page))
}
const names = () => Array.from({ length: localStorage.length }, (_, at) => localStorage.key(at) ?? '')
export const storedKeys = (): string[] => names().filter((name) => !isOurs(name))
export type Keys = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>
export const storage: Keys = {
  get length() {
    return localStorage.length
  },
  key: (at: number) => localStorage.key(at),
  getItem: get,
  setItem: say,
  removeItem: drop,
}
let turn: Promise<unknown> = Promise.resolve()
let waiting: Promise<Recorded> | null = null
export function recorded(): Promise<Recorded> {
  if (waiting) return waiting
  waiting = turn.then(landed)
  turn = Promise.allSettled([waiting])
  return waiting
}
async function landed(): Promise<Recorded> {
  waiting = null
  const going = [...owed]
  const groupsGoing = [...whole]
  const landing = new Map<string, Row>()
  if (going.length)
    await inTable(
      'readwrite',
      (rows) => going.map(([key]) => rows.get(key) as IDBRequest<Keyed | undefined>),
      (rows, there) => {
        for (const [at, [key, mine]] of going.entries()) {
          const row = lands(mine, there[at] ?? NEVER)
          landing.set(key, row)
          rows.put({ key, ...row })
        }
        if (unseen) rows.delete(TAKEN)
      },
    )
  for (const [key, mine] of going) if (owed.get(key) === mine) owed.delete(key)
  for (const group of groupsGoing) {
    put(settles(group))
    whole.delete(group)
  }
  for (const [key, row] of landing) if (row.at > rowIn(get, key).at) raise(key, row)
  return new Recorded()
}
function raise(key: string, row: Row): void {
  try {
    put(counted(key, row))
  } catch (error) {
    refuse(error)
  }
}
export const takeBack = (older: Promise<Older | null>): Promise<void> =>
  taking(older).catch((error: unknown) => {
    refuse(error)
    throw error
  })
async function taking(older: Promise<Older | null>): Promise<void> {
  const [copy] = await Promise.allSettled([older])
  const left = copy.status === 'fulfilled' ? copy.value : null
  unseen = copy.status === 'rejected' || left !== null
  let table: Rows = new Map()
  await inTable(
    left ? 'readwrite' : 'readonly',
    (rows) => [rows.getAll() as IDBRequest<Keyed[]>],
    (rows, [there = []]) => {
      table = new Map(there.map(({ key, text, at }) => [key, { text, at }]))
      if (!left) return
      const news = taken(left, names(), get, table)
      for (const [key, row] of news) rows.put({ key, ...row })
      table = new Map([...table, ...news])
    },
  )
  unseen = copy.status === 'rejected'
  put(putsBack(names(), get, table))
  for (const key of keysCounted(names())) {
    const row = rowIn(get, key)
    if (row.at > (table.get(key) ?? NEVER).at) owed.set(key, { row, whence: 'found' })
  }
  for (const group of groupsIn(names())) whole.add(group)
  send()
  if (copy.status === 'rejected') throw copy.reason
}
