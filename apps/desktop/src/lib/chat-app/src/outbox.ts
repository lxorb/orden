import type { FileRef } from '@orden/chats'
import { ulid, ulidTime } from '@orden/chats/ids'
import { account } from '../../accounts/src/api'
import { heldDatabase } from '../../held-database/src/api'
import { log } from '../../platform/src/api'

export interface ParcelFile {
  readonly name: string
  readonly type: string
  readonly bytes: Uint8Array
}
export interface Parcel {
  readonly chat: string
  readonly body: string
  readonly files: readonly ParcelFile[]
}
interface Kept extends Parcel {
  readonly id: string
  readonly account: string
}
export interface Carrier {
  readonly ready: boolean
  post(
    chat: string,
    draft: { body: string; message?: string; account?: string; kept?: boolean; files?: FileRef[] },
  ): Promise<unknown>
  refOf(file: File): Promise<FileRef>
}
const STORE = 'parcels'
const PATIENCE = 3 * 24 * 60 * 60 * 1000
const FIRST_WAIT = 30_000
const MOST_WAIT = 60 * 60 * 1000
const held = heldDatabase('orden-chat-shares', 1, (request) => {
  request.result.createObjectStore(STORE, { keyPath: 'id' })
})
async function within<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = await held.transaction(STORE, mode)
  return new Promise((done, failed) => {
    const request = run(tx.objectStore(STORE))
    tx.oncomplete = () => done(request.result)
    tx.onabort = () => failed(tx.error ?? new Error('the shares to send could not be kept'))
  })
}
async function dropAll(user: string): Promise<void> {
  await within('readwrite', (store) => {
    const walking = store.openCursor()
    walking.onsuccess = () => {
      const at = walking.result
      if (!at) return
      if ((at.value as Kept).account === user) at.delete()
      at.continue()
    }
    return walking
  })
}
const fileOf = (one: ParcelFile): File => new File([new Uint8Array(one.bytes)], one.name, { type: one.type })
export async function leave(parcels: readonly Parcel[]): Promise<void> {
  const who = account.user?.id
  if (!who) throw new Error('nobody is signed in')
  const now = Date.now()
  for (const [at, one] of parcels.entries()) {
    const kept: Kept = { ...one, id: ulid(now + at, Math.random), account: who }
    await within('readwrite', (store) => store.put(kept))
  }
}
export function outbox(carrier: Carrier, gaveUp: () => void) {
  let running: Promise<boolean> | null = null
  let waits = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let dropped: Promise<void> = Promise.resolve()
  async function send(one: Kept): Promise<boolean> {
    try {
      const files = await Promise.all(one.files.map((file) => carrier.refOf(fileOf(file))))
      await carrier.post(one.chat, {
        body: one.body,
        message: one.id,
        account: one.account,
        kept: true,
        ...(files.length ? { files } : {}),
      })
    } catch (error) {
      if (Date.now() - (ulidTime(one.id) ?? 0) < PATIENCE) return false
      log('error', `share: not sent in three days: ${String(error)}`)
      gaveUp()
    }
    await within('readwrite', (store) => store.delete(one.id))
    return true
  }
  async function sendAll(): Promise<boolean> {
    await dropped
    const who = account.user?.id
    if (!carrier.ready || !who) return false
    const all = await within('readonly', (store) => store.getAll() as IDBRequest<Kept[]>)
    let sent = true
    for (const one of all.filter((each) => each.account === who)) {
      if (account.user?.id !== who) return false
      sent = (await send(one)) && sent
    }
    return sent
  }
  function flush(): Promise<boolean> {
    clearTimeout(timer)
    if (running) return running.then(() => flush())
    running = sendAll()
      .catch(() => false)
      .then((sent) => {
        running = null
        waits = sent ? 0 : waits + 1
        if (!sent) timer = setTimeout(() => void flush(), Math.min(MOST_WAIT, FIRST_WAIT * 2 ** (waits - 1)))
        return sent
      })
    return running
  }
  return {
    flush,
    watch(): () => void {
      const go = () => void flush()
      window.addEventListener('online', go)
      account.forgetWithSession((_kept, accountGone, user) => {
        if (accountGone && user) {
          dropped = dropped
            .then(() => dropAll(user))
            .catch((error: unknown) =>
              log('warn', `share: a deleted account's shares were not dropped: ${String(error)}`),
            )
        }
      })
      go()
      return () => {
        clearTimeout(timer)
        window.removeEventListener('online', go)
      }
    },
  }
}
