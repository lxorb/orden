import type { FileRef, Post } from '@orden/chats'
import { unawaited } from '@orden/contracts'
import { ulidTime } from '@orden/chats/ids'
import { dropDatabase, existingDatabase } from '../../held-database/src/api'
import { log } from '../../platform/src/api'
import { cacheOf, kept } from './kept-cache'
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
  const stays = (error: unknown) => log('warn', `chats: a share left to send stays where it was: ${String(error)}`)
  const old = await existingDatabase(OLD).catch(stays)
  if (!old) return
  try {
    for (const share of await old.within<Share[]>('parcels', 'readonly', (parcels) => parcels.getAll()))
      await take(share)
        .then(() => old.within('parcels', 'readwrite', (parcels) => parcels.delete(share.id)))
        .catch(stays)
    if (!(await old.within('parcels', 'readonly', (parcels) => parcels.count())))
      unawaited(dropDatabase(OLD).catch(stays))
  } catch (error) {
    stays(error)
  } finally {
    old.close()
  }
}
