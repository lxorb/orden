import { embedKind, type LinkKind } from '@orden/markdown/links'
import { pictureEdits, pictureLinks, pictureName, pictureSource } from '@orden/markdown/pictures-written'
import { type Change, changeOf } from '@orden/scan/search/replace'
import { keptAway } from '../../away/src/api'
import { links } from '../../link-index/src/api'
import { afterQuiet, isPictureCopy, joinPath, log, samePath, withinSpace } from '../../platform/src/api'
import { storeImage, uploadsPictures } from './assets'
import { type HoldsNotes, noteText, writeUnasked } from './note-text'
import { findPicture, pictureFile } from './pictures-found'

const ARRIVALS_SETTLE = 2_000
const namesCopy = (target: string): boolean => pictureSource(target).kind === 'kept' && isPictureCopy(target)
const localPicture = (target: string): boolean =>
  embedKind(target.split(/[?#]/)[0] ?? '') === 'image' && (pictureSource(target).kind === 'local' || namesCopy(target))
const toMend = (path: string, link: { kind: LinkKind; target: string }): boolean =>
  localPicture(link.target) && (namesCopy(link.target) || links.reachedOf(path, link) === null)
function brokenIn(root: string): string[] {
  return links
    .held()
    .filter((note) => note.links.some((link) => link.embed && toMend(joinPath(root, note.path), link)))
    .map((note) => joinPath(root, note.path))
}
function beingWritten(ws: HoldsNotes, path: string): boolean {
  const open = ws.documentAt(path)
  return open !== null && (open.dirty || open.shared !== null)
}
async function mended(root: string, path: string, before: string): Promise<Change | null> {
  const moved = new Map<string, string>()
  for (const link of pictureLinks(before)) {
    const target = link.target.trim()
    const kind = link.written === 'wikilink' ? 'wikilink' : 'markdown'
    if (moved.has(link.target) || !toMend(path, { kind, target })) continue
    const found = await findPicture(root, path, target, (name) => links.fileFor(name, path))
    if (!found || (found.inside !== null && !uploadsPictures())) continue
    const file = await pictureFile(found.bytes, pictureName(target))
    if (typeof file === 'string') continue
    const address = await storeImage(file, path).catch(() => null)
    if (address) moved.set(link.target, address)
  }
  return moved.size ? changeOf(path, before, pictureEdits(before, moved)) : null
}
export async function mendPictures(ws: HoldsNotes, root: string, only?: readonly string[]): Promise<number> {
  await links.scanned()
  if (!samePath(links.rootOf(), root)) return 0
  const changes: Change[] = []
  const broken = only ?? brokenIn(root)
  await keptAway.bringAhead(broken)
  for (const path of broken) {
    if (!samePath(ws.activeSpace?.root, root)) return 0
    if (beingWritten(ws, path)) continue
    const before = await noteText(ws, path)
    if (before === null) continue
    const change = await mended(root, path, before).catch((error: unknown) => {
      log('warn', `pictures of ${path} not mended - ${String(error)}`)
      return null
    })
    if (change) changes.push(change)
  }
  const fresh = changes.filter((change) => !beingWritten(ws, change.path))
  return (await writeUnasked(ws, fresh)).written
}
let hearing = false
export function mendWhenArrived(ws: HoldsNotes): void {
  if (hearing) return
  hearing = true
  const waiting = new Set<string>()
  const mend = afterQuiet(() => {
    const root = ws.activeSpace?.root
    const paths = [...waiting].filter((path) => root !== undefined && withinSpace(root, path) !== null)
    waiting.clear()
    return root !== undefined && paths.length ? mendPictures(ws, root, paths) : undefined
  }, ARRIVALS_SETTLE)
  links.hearSaves((path, content, by) => {
    if (by !== 'arrived' || !pictureLinks(content).some((link) => localPicture(link.target))) return
    waiting.add(path)
    mend()
  })
}
