import { BASE, account, usage } from '../../accounts/src/api'
import { asked, drawable, isPictureFile, isPicturePath, log, sha256, spaceRelative } from '../../platform/src/api'
import { editedInPlace, saveAsset } from '../../file-writes/src/api'
import { links } from '../../link-index/src/api'
import { ASSETS } from '../../tree/src/api'
import { busy, message } from '../../ui-kit/src/api'
import type { NoteDoc, Tab } from '../../documents/src/api'
import { workspace } from './workspace.svelte'
import { sayNotice, syncStore, unawaited } from '@orden/contracts'

function extensionFor(type: string, name: string): string {
  const fromName = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  if (fromName && fromName.length <= 5) return fromName
  const fromType = type.split('/')[1]?.replace('+xml', '')
  return fromType && /^[a-z0-9]+$/.test(fromType) ? fromType : 'png'
}
const UNSAVED = 'Save it first to add files to it.'
const NOT_KEPT = 'That file could not be kept.'
export const uploadsPictures = (): boolean => !!account.me && !!account.user?.id
const fits = (size: number): boolean => !usage.full && (usage.limit <= 0 || usage.used + size <= usage.limit)
export async function storeImage(given: File, notePath: string | null): Promise<string | null> {
  const file = await drawable(given)
  const bytes = await file.arrayBuffer()
  const hash = await sha256(bytes)
  const kept = await inAccount(file, bytes, hash, notePath)
  if (kept) return kept.address
  if (!notePath) throw new Error(UNSAVED)
  return besideNote(bytes, notePath, `${hash.slice(0, 16)}.${extensionFor(file.type, file.name)}`)
}
export async function keepPicture(
  file: File,
  notePath: string | null,
): Promise<{ address: string; uploaded: boolean }> {
  const bytes = await file.arrayBuffer()
  const kept = await inAccount(file, bytes, await sha256(bytes), notePath)
  if (!kept) throw new Error(NOT_KEPT)
  return { address: kept.address, uploaded: await kept.landed }
}
async function inAccount(file: File, bytes: ArrayBuffer, hash: string, notePath: string | null) {
  const whose = account.me ? account.user?.id : undefined
  if (!whose) return null
  if (!fits(bytes.byteLength)) throw new Error('That image does not fit in your storage.')
  const root = notePath ? workspace.rootHolding(notePath) : null
  const space = (root ? syncStore()?.remoteIdFor(root) : null) ?? undefined
  const owed = { hash, type: file.type || 'image/png', bytes, whose, ...(space ? { space } : {}) }
  const held = await import('./pictures-owed').then(({ owe }) => owe(owed)).catch(() => null)
  return held && { address: `${BASE}/i/${hash}.${extensionFor(file.type, file.name)}`, landed: held.landed }
}
export function accountAddress(stored: string): string | null {
  if (!stored.startsWith(`${BASE}/i/`)) return null
  return /^https?:\/\//i.test(stored) ? stored : new URL(stored, location.href).href
}
export async function storing(note: NoteDoc, store: () => Promise<void>): Promise<void> {
  try {
    await workspace.whileHeld(note, store)
  } catch (error) {
    sayNotice(message(error, NOT_KEPT))
  }
}
async function storedFor(
  tab: Tab,
  label: string,
  refused: string,
  store: (notePath: string | null) => Promise<string | null>,
): Promise<string | null> {
  try {
    return await busy.run(label, async () => {
      const src = await store(await workspace.savedFirst(tab))
      if (!workspace.documents.includes(tab.note)) throw new Error(NOT_KEPT)
      return src
    })
  } catch (error) {
    sayNotice(message(error, refused))
    return null
  } finally {
    unawaited(usage.refresh())
  }
}
export const imageInto = (file: File, tab: Tab): Promise<string | null> =>
  storedFor(tab, 'Storing the image', 'That image does not fit in your storage.', (path) => storeImage(file, path))
export const fileInto = (file: File, tab: Tab): Promise<string | null> =>
  isPictureFile(file)
    ? imageInto(file, tab)
    : storedFor(tab, 'Storing the file', NOT_KEPT, (path) => storeAttachment(file, path))
const MOST_BYTES = 24 * 1024 * 1024
export async function storeAttachment(file: File, notePath: string | null): Promise<string | null> {
  if (!notePath) throw new Error(UNSAVED)
  if (file.size > MOST_BYTES) throw new Error('That file is larger than a note can keep.')
  const bytes = await file.arrayBuffer()
  const name = editedInPlace(file.name)
    ? file.name
    : `${(await sha256(bytes)).slice(0, 16)}.${extensionFor(file.type, file.name)}`
  const written = await kept(bytes, notePath, name)
  if (!written) return null
  unawaited(workspace.loadTree())
  return written
}
export const storeBeside = (bytes: ArrayBuffer, notePath: string, name: string): Promise<string | null> =>
  kept(bytes, notePath, name).catch(() => null)
async function kept(bytes: ArrayBuffer, notePath: string, name: string): Promise<string | null> {
  const { pictureFile } = await import('./pictures-found')
  const picture = isPicturePath(name) ? await pictureFile(new Uint8Array(bytes), name) : null
  const drawn = picture instanceof File ? await storeImage(picture, notePath).catch(() => null) : null
  return drawn ?? besideNote(bytes, notePath, name)
}
const slashed = (path: string): string => path.replace(/\\/g, '/')
export function assetFolder(notePath: string, spaceRoot: string | null): string {
  const root = slashed(spaceRoot ?? '').replace(/\/+$/, '')
  const note = slashed(notePath)
  const depth = root && note.startsWith(`${root}/`) ? note.slice(root.length + 1).split('/').length - 1 : 0
  return `${'../'.repeat(depth)}${ASSETS}`
}
async function besideNote(bytes: ArrayBuffer, notePath: string, name: string): Promise<string | null> {
  const root = workspace.rootHolding(notePath)
  const folder = assetFolder(notePath, root)
  const written = await asked(() => saveAsset(notePath, folder, name, new Uint8Array(bytes))).catch(
    (error: unknown) => {
      log('warn', `${name} is not kept beside ${notePath}: ${String(error)}`)
      throw new Error(NOT_KEPT)
    },
  )
  const relative = written === null || root === null ? null : spaceRelative(root, notePath, written)
  if (root !== null && relative) links.fileWritten(root, relative)
  return written
}
