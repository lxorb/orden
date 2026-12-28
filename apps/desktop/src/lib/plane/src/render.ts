import { type EmbeddedNote, renderMarkdown } from '@orden/markdown'
import { pageOfSubpath } from '@orden/markdown/canvas'
import { embedKind, isTabFile, parseWikilink, sectionOf } from '@orden/markdown/links'
import { BASE } from '../../accounts/src/api'
import { accountAddress } from '../../workspace/src/api'
import { isPicturePath, assetUrl, heldPicture, imageUrl, joinPath, picturesDrawn } from '../../platform/src/api'
import { enginesArrived } from './engines.svelte'
import { links, orHere } from '../../link-index/src/api'
import { pointer, withPictures } from '../../reading/src/api'
import { ticked } from './tick'

const MOST = 600
const cache = new Map<string, string>()
let at = -1
export function cardHtml(text: string, canvasPath: string | null, trusted: boolean): string {
  if (at !== links.version) {
    at = links.version
    cache.clear()
  }
  const key = `${trusted ? 'own' : 'theirs'}\n${enginesArrived()}\n${String(picturesDrawn())}\n${canvasPath ?? ''}\n${text}`
  const held = cache.get(key)
  if (held !== undefined) return held
  const card = { text, path: orHere(canvasPath) } as const
  const html = ticked(
    withPictures(
      renderMarkdown(text, {
        footnotes: true,
        escapeHtml: !trusted,
        resolveLink: pointer(card),
      }),
      card,
    ),
  )
  if (cache.size >= MOST) cache.clear()
  cache.set(key, html)
  return html
}
export { isPicturePath as isPicture }
export function pageOfFile(node: { subpath?: string }): number {
  return pageOfSubpath(node.subpath) ?? 1
}
export function fileUrl(file: string, root: string | null): string {
  const held = heldPicture(file)
  if (held) return held
  if (/^https?:\/\//i.test(file)) return imageUrl(file)
  return root ? assetUrl(joinPath(root, file)) : file
}
export function keptByAccount(file: string, signedIn: boolean): string | null {
  if (!signedIn || !/^i\/[0-9a-f]{64}\.[a-z0-9]+$/i.test(file)) return null
  const address = accountAddress(`${BASE}/${file}`)
  return address ? imageUrl(address) : null
}
export type FileShown = 'picture' | 'sound' | 'film' | 'pdf' | 'file' | 'words'
export function fileShown(file: string): FileShown {
  const bare = file.replace(/[?#].*$/, '')
  if (isPicturePath(bare)) return 'picture'
  const kind = embedKind(bare)
  if (kind === 'audio') return 'sound'
  if (kind === 'video') return 'film'
  if (kind === 'pdf') return 'pdf'
  return isTabFile(bare) ? 'file' : 'words'
}
export async function fileSource(
  file: string,
  canvasPath: string | null = null,
  subpath?: string,
): Promise<EmbeddedNote | null> {
  if (fileShown(file) !== 'words') return null
  const note = await links.embedNote(file, orHere(canvasPath), true)
  const named = subpath ? parseWikilink(`x${subpath}`) : null
  if (!note || !named) return note
  const text = sectionOf(note.text, named)
  return text === null ? null : { ...note, text }
}
