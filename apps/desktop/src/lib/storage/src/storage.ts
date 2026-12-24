import {
  counted,
  groupsIn,
  isOurs,
  keysCounted,
  lands,
  NEVER,
  next,
  type Owed,
  putsBack,
  type Row,
  rowIn,
  type Rows,
  sets,
  settles,
} from './row'

const DATABASE = 'orden-kept'
const ROWS = 'rows'
const HEARD_WITHIN = 5_000
interface Keyed extends Row {
  readonly key: string
}
function inTable<Result>(
  mode: IDBTransactionMode,
  run: (rows: IDBObjectStore) => IDBRequest<Result> | null,
): Promise<Result | undefined> {
  return new Promise((resolve, reject) => {
    let running: IDBTransaction | null = null
    const refused = (error: DOMException | null) => reject(error ?? new Error(`${DATABASE} took the change back`))
    const over = AbortSignal.timeout(HEARD_WITHIN)
    over.addEventListener('abort', () => {
      refused(over.reason as DOMException)
      running?.abort()
    })
    const opening = indexedDB.open(DATABASE, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore(ROWS, { keyPath: 'key' })
    opening.onerror = () => refused(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      if (over.aborted) {
        db.close()
        return
      }
      const tx = db.transaction(ROWS, mode, { durability: 'strict' })
      running = tx
      const asked = run(tx.objectStore(ROWS))
      tx.oncomplete = () => {
        running = null
        db.close()
        resolve(asked?.result)
      }
      tx.onabort = () => {
        running = null
        db.close()
        refused(tx.error)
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
  const write = (rows: IDBObjectStore) => {
    for (const [key, mine] of going) {
      const there = rows.get(key) as IDBRequest<Keyed | undefined>
      there.onsuccess = () => {
        const row = lands(mine, there.result ?? NEVER)
        landing.set(key, row)
        rows.put({ key, ...row })
      }
    }
    return null
  }
  if (going.length) await inTable('readwrite', write)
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
export interface Older {
  readonly values: Readonly<Record<string, string>>
  readonly gone: readonly string[]
}
function takeOlder({ values, gone }: Older): void {
  const said: [string, string | null][] = [...Object.entries(values), ...gone.map((key): [string, null] => [key, null])]
  for (const [key, text] of said) {
    const here = rowIn(get, key)
    if (here.at !== NEVER.at && here.text !== text) continue
    if (text === null) drop(key)
    else say(key, text)
  }
}
export const takeBack = (older: Promise<Older | null>): Promise<void> =>
  taking(older).catch((error: unknown) => {
    refuse(error)
    throw error
  })
async function taking(older: Promise<Older | null>): Promise<void> {
  const reading = inTable('readonly', (rows) => rows.getAll() as IDBRequest<Keyed[]>)
  const [rows = [], left] = await Promise.all([reading, older])
  const table = new Map(rows.map(({ key, text, at }) => [key, { text, at }]))
  put(putsBack(names(), get, table))
  if (left) takeOlder(left)
  for (const key of keysCounted(names())) {
    const row = rowIn(get, key)
    if (row.at > (table.get(key) ?? NEVER).at) owed.set(key, { row, whence: 'found' })
  }
  for (const group of groupsIn(names())) whole.add(group)
  send()
}
