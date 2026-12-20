import { BASE, account, usage } from '../../accounts/src/api'
import { assetFolder } from '../../modes/src/api'
import { asked, holdPicture, sha256, spaceRelative } from '../../platform/src/api'
import { editedInPlace, saveAsset } from '../../file-writes/src/api'
import { links } from '../../link-index/src/api'
import { workspace } from './workspace.svelte'
import { syncStore, unawaited } from '@orden/contracts'

function extensionFor(type: string, name: string): string {
  const fromName = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  if (fromName && fromName.length <= 5) return fromName
  const fromType = type.split('/')[1]?.replace('+xml', '')
  return fromType && /^[a-z0-9]+$/.test(fromType) ? fromType : 'png'
}
const UNSAVED = 'Save it first to add files to it.'
export const uploadsPictures = (): boolean => !!account.accountToken && !!account.user?.id
const fits = (size: number): boolean => !usage.full && (usage.limit <= 0 || usage.used + size <= usage.limit)
interface KeptPicture {
  address: string
  uploaded: boolean
}
export async function storeImage(file: File, notePath: string | null): Promise<string | null> {
  return (await keptPicture(file, notePath, false))?.address ?? null
}
export async function keepPicture(file: File, notePath: string | null): Promise<KeptPicture | null> {
  return keptPicture(file, notePath, true)
}
async function keptPicture(file: File, notePath: string | null, landed: boolean): Promise<KeptPicture | null> {
  const bytes = await file.arrayBuffer()
  const hash = await sha256(bytes)
  const extension = extensionFor(file.type, file.name)
  const type = file.type || 'image/png'
  const whose = account.accountToken ? account.user?.id : undefined
  if (whose) {
    if (!fits(bytes.byteLength)) throw new Error('That image does not fit in your storage.')
    holdPicture(hash, new Blob([bytes], { type }))
    const root = notePath ? workspace.rootHolding(notePath) : null
    const space = (root ? syncStore()?.remoteIdFor(root) : null) ?? undefined
    const owed = { hash, type, bytes, whose, ...(space ? { space } : {}) }
    const owing = import('./pictures-owed')
    const address = `${BASE}/i/${hash}.${extension}`
    if (!landed) {
      void owing.then(({ owe }) => owe(owed))
      return { address, uploaded: false }
    }
    return { address, uploaded: await (await owing).oweLanded(owed) }
  }
  if (!notePath) throw new Error(UNSAVED)
  const written = await storeBeside(bytes, notePath, `${hash.slice(0, 16)}.${extension}`)
  return written === null ? null : { address: written, uploaded: true }
}
export function accountAddress(stored: string): string | null {
  if (!stored.startsWith(`${BASE}/i/`)) return null
  return /^https?:\/\//i.test(stored) ? stored : new URL(stored, location.href).href
}
const MOST_BYTES = 24 * 1024 * 1024
export async function storeAttachment(file: File, notePath: string | null): Promise<string | null> {
  if (!notePath) throw new Error(UNSAVED)
  if (file.size > MOST_BYTES) throw new Error('That file is larger than a note can keep.')
  const bytes = await file.arrayBuffer()
  const name = editedInPlace(file.name)
    ? file.name
    : `${(await sha256(bytes)).slice(0, 16)}.${extensionFor(file.type, file.name)}`
  const written = await storeBeside(bytes, notePath, name)
  if (!written) return null
  unawaited(workspace.loadTree())
  return written
}
export async function storeBeside(bytes: ArrayBuffer, notePath: string, name: string): Promise<string | null> {
  const root = workspace.rootHolding(notePath)
  const folder = assetFolder(notePath, root)
  const written = await asked(() => saveAsset(notePath, folder, name, new Uint8Array(bytes))).catch(() => null)
  const relative = written === null || root === null ? null : spaceRelative(root, notePath, written)
  if (root !== null && relative) links.fileWritten(root, relative)
  return written
}
