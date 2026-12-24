import { isPagesTarget, isPdfTarget } from '@orden/markdown/links'
import { account } from '../../accounts/src/api'
import { keptAway } from '../../away/src/api'
import type { Binning, Kept } from '../../file-undo/src/api'
import type { FileOps } from '../../file-ops/src/api'
import type { Entry, Read } from '@orden/contracts'
import {
  binTaking,
  folderOf,
  isMarkdownPath,
  look,
  removeTaking,
  samePath,
  versionKept,
  within,
} from '../../platform/src/api'
import { rowIds } from '../../tree/src/api'
import type { Listing } from './undoing'

interface Bins {
  readonly fileOps: FileOps
  savedUnder(paths: readonly string[]): Promise<void>
  documentAt(path: string): { readonly text: string } | null
  rootHolding(path: string): string | null
  loadTree(): Promise<void>
}
export async function bin(ws: Bins, path: string, isFolder: boolean, how: Binning = {}): Promise<Kept | null> {
  const { madeHere = false, settled = false, id = rowIds.idOf(path) } = how
  if (!settled) await ws.savedUnder([path])
  const words = !isFolder && !isPdfTarget(path)
  const read = words ? await look(path) : null
  const onDisk = read?.kind === 'text' ? read.text : null
  const open = words ? ws.documentAt(path)?.text : undefined
  const content = open && open !== onDisk ? open : onDisk
  if (content) await versionKept(path, content)
  const away = content === null && !!keptAway.at(path)
  const unread = words && content === null && !away
  const mayHold = account.signedIn && !madeHere && !unread && !(!isFolder && isPagesTarget(path))
  const seen: Read = away ? { kind: 'gone' } : (read ?? { kind: 'unread' })
  const held = mayHold ? await accountHolds(ws, path, isFolder) : null
  const gone = {
    op: 'removed',
    path,
    kind: isFolder ? 'folder' : 'file',
    root: ws.rootHolding(path),
  } as const
  try {
    if (held && !held.listing) {
      rowIds.sameAt(path, id)
      await ws.fileOps.doing({ ...gone, back: held.back }, async () => removeTaking(path, seen))
      return words ? { content: content ?? '', back: held.back } : null
    }
    let trashId: string | undefined
    await ws.fileOps.doing({ ...gone, ...(held ? { back: held.back } : {}) }, async () => {
      const sent = { kind: isFolder ? 'folder' : 'note', ...(held ? { held: held.listing } : {}) }
      rowIds.sameAt(path, id)
      trashId = (await binTaking<{ id: string } | null>(path, seen.kind === 'text' ? seen : { kind: 'unread' }, sent))
        ?.id
      return trashId
    })
    if (trashId !== undefined) return { content: content ?? '', trashId, ...(isFolder ? { folder: true } : {}) }
    return held?.kept ? { content: '', folder: true, ...held.kept, back: held.back } : null
  } catch (error) {
    await ws.loadTree()
    throw error
  }
}
interface HeldThere {
  back: string
  listing?: Listing
  kept?: Pick<Kept, 'notes' | 'folders'> | null
}
async function accountHolds(ws: Bins, path: string, isFolder: boolean): Promise<HeldThere | null> {
  if (!isFolder && !isMarkdownPath(path)) return null
  const root = ws.rootHolding(path)
  if (!root) return null
  const { sync } = await import('../../sync-store/src/api')
  if (account.space(sync.remoteIdFor(root))?.role !== 'owner') return null
  const back = sync.tracked(path)?.id ?? crypto.randomUUID()
  if (!isFolder) return (await sync.holds(path)) ? { back } : null
  const { accountHoldsAll, heldIn } = await import('./undoing')
  const listing = await accountHoldsAll(path)
  return listing && { back, listing, kept: await heldIn(path) }
}
interface Widens {
  readonly spaces: readonly { root: string }[]
  entryAt(path: string): Entry | null
  keepsArchived(path: string): boolean
}
export function widened(ws: Widens, paths: readonly string[]): string[] {
  const going = new Set(paths)
  for (const path of paths) {
    let at = path
    while (at !== folderOf(at)) {
      const up = folderOf(at)
      if (going.has(up) || ws.spaces.some((one) => samePath(one.root, up)) || ws.keepsArchived(up)) break
      const entry = ws.entryAt(up)
      if (!entry?.is_dir || !entry.children.every((one) => one.name.startsWith('.') || going.has(one.path))) break
      going.add(up)
      at = up
    }
  }
  const all = [...going]
  return all.filter((one) => !all.some((other) => other !== one && within(other, one) !== null))
}
