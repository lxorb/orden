import type { FileRef, Post } from '@orden/chats'
import { ulidTime } from '@orden/chats/ids'
import { log } from '../../platform/src/api'
import { kept } from './held-files.svelte'
import { cacheOf } from './kept-cache'
import { described } from './view/attachments.svelte'
import { prepared } from './view/prepare'

const OLD = 'orden-chat-shares'
interface Share {
  id: string
  account: string
  chat: string
  body: string
  files: { name: string; type: string; bytes: Uint8Array }[]
}
const answered = <T>(request: IDBRequest<T>) =>
  new Promise<T>((done, failed) => {
    request.onsuccess = () => done(request.result)
    request.onerror = () => failed(request.error ?? new Error('no answer'))
  })
async function take({ id, account, chat, body, files }: Share): Promise<void> {
  const refs: FileRef[] = []
  const holds: string[] = []
  for (const [at, { name, type, bytes }] of files.entries()) {
    const file = await described(await prepared(new File([new Uint8Array(bytes)], name, { type })))
    const row = `${id}-${String(at)}`
    await kept.owe(account, row, { ...file, id: row, who: account, draft: chat })
    refs.push(file.ref)
    holds.push(row)
  }
  const event: Post = { kind: 'post', id, message: id, body, ...(refs.length ? { files: refs } : {}) }
  const row = { id, chat, event, madeAt: ulidTime(id) ?? Date.now(), tries: 0, refused: null, holds }
  await (await cacheOf(account, true)).write([{ t: 'queue', row }])
}
export async function takeOldShares(): Promise<void> {
  const opening = indexedDB.open(OLD)
  opening.onupgradeneeded = () => opening.transaction?.abort()
  const old = await answered(opening).catch(() => null)
  if (!old) return
  const parcels = () => old.transaction('parcels', 'readwrite').objectStore('parcels')
  const stays = (error: unknown) => log('warn', `chats: a share left to send stays where it was: ${String(error)}`)
  try {
    for (const share of await answered(parcels().getAll() as IDBRequest<Share[]>))
      await take(share)
        .then(() => answered(parcels().delete(share.id)))
        .catch(stays)
    if (!(await answered(parcels().count()))) indexedDB.deleteDatabase(OLD)
  } catch (error) {
    stays(error)
  } finally {
    old.close()
  }
}
