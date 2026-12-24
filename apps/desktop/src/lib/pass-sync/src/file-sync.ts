import type { SignIn } from '../../accounts/src/api'
import { fileApi, FileRefused, type FileApi } from './file-api'
import { refusedWaiting, renamedWaiting, settledWaiting, waitingFiles, type FileWaiting } from './file-queue'
import { readFileParts, type FilePartRow } from './local'
import { envelopeOf, sealPuts } from './rows'
import { mayEdit } from './share-rules'
import { NOT_YOUR_ROLE, TAKEN } from './sync'
import type { SyncWorld } from './sync-world'

export interface WorldFiles {
  api: FileApi
  parts(item: string, file: string): Promise<FilePartRow[]>
}
export type FilesSent = 'sent' | 'again' | 'stuck'
export function worldFiles(base: string, me: SignIn): WorldFiles {
  return { api: fileApi(base, me), parts: readFileParts }
}
const LATER = new Set([404, 409])
const NEVER = new Set([400, 403, 413])
async function sentOne(world: SyncWorld, files: WorldFiles, one: FileWaiting): Promise<void> {
  if (one.gone !== null) {
    await files.api.remove(one.gone, one.item, one.file)
    return
  }
  const row = (await world.rows.items()).find((it) => it.id === one.item && !it.deleted)
  if (!row) return
  const parts = (await files.parts(one.item, one.file)).sort((a, b) => a.part - b.part)
  if (parts.length !== one.parts) throw new FileRefused(400, 'not a file', true)
  for (const part of parts) {
    await files.api.put(row.vault, one.item, one.file, part.part, part.parts, part.bytes)
  }
}
async function settled(world: SyncWorld, one: FileWaiting, refused?: string): Promise<void> {
  await world.exclusive(async () => {
    const waiting = refused === undefined ? settledWaiting(world.rows, one) : refusedWaiting(world.rows, one, refused)
    return { change: { meta: [await waiting] }, answer: undefined }
  })
}
async function madeAnew(world: SyncWorld, files: WorldFiles, one: FileWaiting): Promise<FilesSent> {
  return await world.whole<FilesSent>(async (held) => {
    if (!held) return { answer: 'stuck' }
    const place = held.items.get(one.item)
    const listed = place?.item.attachments.find((it) => it.id === one.file)
    if (!place || !listed) return { change: { meta: [await settledWaiting(world.rows, one)] }, answer: 'sent' }
    const { item, key: itemKey } = place
    if (!mayEdit(held.vaults.get(item.vault)?.vault)) return { answer: 'stuck' }
    const { copiedAttachment } = await import('./attachments')
    const own = { id: one.item, itemKey }
    const copy = await copiedAttachment(listed, await files.parts(one.item, one.file), own, own)
    if (!copy.files.length) return { answer: 'stuck' }
    const attachments = item.attachments.map((it) => (it === listed ? copy.attachment : it))
    const envelope = { ...envelopeOf(item), attachments }
    const { change } = await sealPuts(world.rows, held, [{ vault: item.vault, id: item.id, envelope }])
    const meta = [await renamedWaiting(world.rows, one, copy.attachment.id)]
    const dropFiles = [{ item: one.item, file: one.file }]
    return { change: { ...change, files: copy.files, dropFiles, meta }, answer: 'again' }
  })
}
async function dueNow(world: SyncWorld, one: FileWaiting): Promise<'send' | 'wait' | 'drop'> {
  if ((await world.rows.items()).some((it) => it.id === one.item && it.pending)) return 'wait'
  if (one.gone === null && one.refused !== NOT_YOUR_ROLE) return one.refused === undefined ? 'send' : 'wait'
  return await world.whole<'send' | 'wait' | 'drop'>((held) => {
    if (!held) return Promise.resolve({ answer: 'wait' })
    const places = [...held.places.values()].filter(({ item }) => item.id === one.item)
    const listing = places.filter(({ item }) => item.attachments.some((it) => it.id === one.file))
    if (one.gone !== null) return Promise.resolve({ answer: places.length && !listing.length ? 'send' : 'drop' })
    const isAllowed = listing.some(({ item }) => mayEdit(held.vaults.get(item.vault)?.vault))
    return Promise.resolve({ answer: isAllowed ? 'send' : 'wait' })
  })
}
export async function pushedFiles(world: SyncWorld): Promise<FilesSent> {
  const files = await world.files?.()
  if (!files) return 'sent'
  let all: FilesSent = 'sent'
  for (const one of await waitingFiles(world.rows)) {
    const due = await dueNow(world, one)
    if (due === 'wait') continue
    try {
      if (due === 'send') await sentOne(world, files, one)
      await settled(world, one)
    } catch (error) {
      if (error instanceof TypeError) all = 'stuck'
      else if (!(error instanceof FileRefused)) throw error
      else if (error.told && NEVER.has(error.status)) {
        await settled(world, one, one.gone === null ? error.message : undefined)
      } else if (error.told && error.message === TAKEN) {
        const made = await madeAnew(world, files, one)
        if (all !== 'stuck' && made !== 'sent') all = made
      } else all = LATER.has(error.status) && all === 'sent' ? 'again' : 'stuck'
    }
  }
  return all
}
