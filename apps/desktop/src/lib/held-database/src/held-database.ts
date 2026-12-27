import { tried, whenQuiet, quietly } from '../../platform/src/api'
import type { DatabaseName } from './databases'

export type Steps<Result> = Generator<IDBRequest, Result>
type Answer<Result> = IDBRequest<Result> | Steps<Result> | (Result extends PromiseLike<unknown> ? never : Result)
export const ANSWERS_WITHIN = 5_000
export interface HeldDatabase {
  within<Result>(
    stores: string | readonly string[],
    mode: IDBTransactionMode,
    work: (...stores: IDBObjectStore[]) => Answer<Result>,
  ): Promise<Result>
  shape(): Promise<{ version: number; stores: string[] }>
  close(): void
}
export function* asked<Result>(request: IDBRequest<Result>): Steps<Result> {
  if (request.readyState === 'pending') yield request
  return request.result
}
export function* askedAll<Result>(requests: readonly IDBRequest<Result>[]): Steps<Result[]> {
  const answers: Result[] = []
  for (const request of requests) answers.push(yield* asked(request))
  return answers
}
function stepsOf<Result>(made: Answer<Result>): Steps<Result> | null {
  const { next, readyState, then } = Object(made) as Partial<Steps<Result> & IDBRequest & PromiseLike<unknown>>
  if (then) throw new TypeError('a change waits for nothing but its own requests')
  if (readyState) return asked(made as IDBRequest<Result>)
  return next ? (made as Steps<Result>) : null
}
export function whole<Result>(tx: IDBTransaction, work: () => Answer<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    let answer: { value: Result } | null = null
    let fault: Error | null = null
    const orBack = (run: () => void) => {
      try {
        run()
      } catch (error) {
        fault = error as Error
        tx.abort()
      }
    }
    const go = (steps: Steps<Result>) => {
      const { done, value } = steps.next()
      if (done) answer = { value }
      else value.onsuccess = () => orBack(() => go(steps))
    }
    const undone = () => reject(fault ?? tx.error ?? new Error(`${tx.db.name} took the change back`))
    tx.oncomplete = () => (answer ? resolve(answer.value) : undone())
    tx.onabort = undone
    orBack(() => {
      const made = work()
      const steps = stepsOf(made)
      if (steps) go(steps)
      else answer = { value: made as Result }
    })
  })
}
type Upgrade = (request: IDBOpenDBRequest, oldVersion: number) => void
export function heldDatabase(
  name: DatabaseName | (() => Promise<string>),
  version: number | undefined,
  upgrade: Upgrade,
  answersWithin?: number,
): HeldDatabase {
  let open: Promise<IDBDatabase> | null = null
  const naming = typeof name === 'string' ? () => Promise.resolve(name) : name
  const lost = (was: Promise<IDBDatabase>) => {
    if (open === was) open = null
  }
  const database = (): Promise<IDBDatabase> => {
    if (open) return open
    const opened = (called: string) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(called, version)
        request.onupgradeneeded = (event) => upgrade(request, event.oldVersion)
        request.onsuccess = () => {
          const db = request.result
          db.onversionchange = () => {
            db.close()
            lost(opening)
          }
          db.onclose = () => lost(opening)
          resolve(db)
        }
        request.onerror = () => reject(request.error ?? new Error(`${called} did not open`))
        request.onblocked = () => {
          reject(new Error(`another tab holds ${called} open`))
          request.onsuccess = () => request.result.close()
        }
      })
    const opening: Promise<IDBDatabase> = naming().then(opened)
    open = opening
    opening.catch((error: unknown) => {
      quietly(error)
      lost(opening)
    })
    return opening
  }
  const begun = async (stores: string[], mode: IDBTransactionMode): Promise<IDBTransaction> => {
    const opening = database()
    const begin = (db: IDBDatabase) => db.transaction(stores, mode, { durability: 'strict' })
    const db = await opening
    try {
      return begin(db)
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error
      lost(opening)
      return begin(await database())
    }
  }
  const held: HeldDatabase = {
    within(stores, mode, work) {
      const names = [stores].flat()
      let tx: IDBTransaction | undefined
      const beginning = begun(names, mode)
      const change = beginning.then((on) => whole((tx = on), () => work(...names.map((name) => on.objectStore(name)))))
      if (answersWithin === undefined) return change
      return new Promise((resolve, reject) => {
        const patience = whenQuiet(() => {
          const back = tried(() => (tx?.abort(), true))
          held.close()
          beginning.then((on) => on.abort()).catch(quietly)
          const said = back ? 'did not answer and took it back' : 'has not said yet whether it kept it'
          reject(new Error(`${names.join(' and ')} ${said}`))
        }, answersWithin)
        patience()
        change.then(resolve, reject).finally(() => patience.cancel())
      })
    },
    async shape() {
      const db = await database()
      return { version: db.version, stores: [...db.objectStoreNames] }
    },
    close() {
      const was = open
      open = null
      void was?.then((db) => db.close()).catch(quietly)
    },
  }
  return held
}
export async function existingDatabase(name: string): Promise<HeldDatabase | null> {
  let absent = false
  const aside = (request: IDBOpenDBRequest) => {
    absent = true
    request.transaction?.abort()
  }
  const held = heldDatabase(() => Promise.resolve(name), undefined, aside)
  return held.shape().then(
    () => held,
    (error: unknown) => {
      if (absent) return null
      throw error
    },
  )
}
export async function databasesHere(): Promise<ReadonlyMap<string, number>> {
  const listing = await indexedDB.databases()
  return new Map(
    listing.flatMap(({ name, version }) => (name === undefined || version === undefined ? [] : [[name, version]])),
  )
}
export function dropDatabase(name: string, blocked: () => void = () => undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onblocked = blocked
    request.onerror = () => reject(request.error ?? new Error(`${name} stayed`))
  })
}
