import { type Into, placeKey, reachOf } from '@orden/contracts'
import { type EmbeddedNote, renderMarkdown } from '@orden/markdown'
import { pageOfSubpath } from '@orden/markdown/canvas'
import { embedKind, isTabFile, parseWikilink } from '@orden/markdown/links'
import { sectionOf } from '@orden/markdown/sections'
import { BASE } from '../../accounts/src/api'
import { accountAddress } from '../../workspace/src/api'
import {
  isPicturePath,
  assetUrl,
  heldPicture,
  imageUrl,
  joinPath,
  picturesDrawn,
  shownIn,
} from '../../platform/src/api'
import { enginesArrived } from './engines.svelte'
import { links } from '../../link-index/src/api'
import { pointer, withPictures } from '../../reading/src/api'
import { ticked } from './tick'

const MOST = 600
const WITHIN = /(<a\b[^>]*?) href="\s*(?:#[^"]*)?"/g
const cache = new Map<string, string>()
let at = -1
export function cardHtml(text: string, path: Into, trusted: boolean, rows = false): string {
  if (at !== links.version) {
    at = links.version
    cache.clear()
  }
  const key = `${trusted ? 'own' : 'theirs'}${rows ? ' rows' : ''}\n${enginesArrived()}\n${String(picturesDrawn())}\n${placeKey(path)}\n${text}`
  const held = cache.get(key)
  if (held !== undefined) return held
  const shown = withPictures(
    renderMarkdown(text, {
      footnotes: true,
      rows,
      escapeHtml: !trusted,
      resolveLink: pointer({ text, path }),
    }),
    { text, path },
  ).replace(WITHIN, '$1')
  const html = rows ? shown : ticked(shown)
  if (cache.size >= MOST) cache.clear()
  cache.set(key, html)
  return html
}
export { isPicturePath as isPicture }
export function pageOfFile(node: { subpath?: string }): number {
  return pageOfSubpath(node.subpath) ?? 1
}
export function fileUrl(file: string, from: Into, root: string | null): string {
  const held = heldPicture(file)
  if (held) return held
  const url = /^https?:\/\//i.test(file) ? imageUrl(file) : root ? assetUrl(joinPath(root, file)) : file
  return shownIn(reachOf(from), url)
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
export async function fileSource(file: string, from: Into, subpath?: string): Promise<EmbeddedNote | null> {
  if (fileShown(file) !== 'words') return null
  const note = await links.embedNote(file, from, true)
  const named = subpath ? parseWikilink(`x${subpath}`) : null
  if (!note || !named) return note
  const text = sectionOf(note.text, named)
  return text === null ? null : { ...note, text }
}
