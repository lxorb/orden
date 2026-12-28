import { type Into, pathOf, reachOf } from '@orden/contracts'
import type { PictureResolver } from '@orden/markdown'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { decodeTarget, embedKind, embedWords, encodeTarget, type FoundLink, findLinks } from '@orden/markdown/links'
import { assetUrl, folderOf, imagePath, imageUrl, isRemote, relativePath, shownIn } from '../../platform/src/api'
import { links } from './links.svelte'

function fileNamed(src: string, from: Into, wikilink: boolean): string | null {
  const read = decodeTarget(src)
  const [first, then] = wikilink ? [src, read] : [read, src]
  return links.fileFor(first, from) ?? (first === then ? null : links.fileFor(then, from))
}
export function picturePath(src: string, from: Into, source: string, wikilink = false): string | null {
  if (isRemote(src) || !reachOf(from)(src)) return null
  const held = heldAlready(src)
  if (held !== null) return held
  if (wikilink) return fileNamed(src, from, true)
  const beside = imagePath(src, pathOf(from), source, links.topOf(from))
  if (beside !== null && links.holdsFile(beside)) return beside
  return fileNamed(src, from, false)
}
export function notePicture(src: string, from: Into, source: string, wikilink = false): string {
  const found = picturePath(src, from, source, wikilink)
  const url = found ? assetUrl(found) : imageUrl(src, pathOf(from), source, links.topOf(from))
  return shownIn(reachOf(from), url)
}
function heldAlready(src: string): string | null {
  const read = decodeTarget(src)
  return [read, src].find((one) => ABSOLUTE.test(one) && links.holdsFile(one)) ?? null
}
const ABSOLUTE = /^(?:[a-z]:[\\/]|[\\/])/i
export const picturesOf =
  (note: Into, source: string, finish: (path: string) => string, every = false): PictureResolver =>
  (src, wikilink, from) => {
    if (!every && !wikilink && from?.path === undefined) return null
    const found = from?.path
      ? picturePath(src, from.path, from.text, wikilink)
      : picturePath(src, note, source, wikilink)
    return found === null ? null : finish(found)
  }
function besideNote(notePath: string, path: string): string | null {
  const folder = folderOf(notePath).replace(/\\/g, '/')
  const there = path.replace(/\\/g, '/')
  if (folder.split('/')[0] !== there.split('/')[0]) return null
  return relativePath(folder, there)
}
export const pictureBeside =
  (from: Into): ((path: string) => string) =>
  (path) => {
    const beside = typeof from === 'string' ? besideNote(from, path) : null
    return beside === null ? path : encodeTarget(beside)
  }
function pictureWritten(link: FoundLink, to: string): string {
  if (link.kind !== 'wikilink') return to
  const { alt } = embedWords(link.alias)
  return `![${alt.replace(/[\\[\]]/g, '\\$&')}](${to})`
}
export function picturesWrittenOut(source: string, notePath: Into): string {
  if (typeof notePath !== 'string') return source
  const body = frontMatterBlock(source)?.to ?? 0
  const pictures = findLinks(source).filter(
    (link) => link.embed && link.from >= body && embedKind(link.target) === 'image',
  )
  let out = source
  for (const link of pictures.reverse()) {
    const found = picturePath(link.target, notePath, source, link.kind === 'wikilink')
    if (found === null) continue
    const to = pictureBeside(notePath)(found)
    const [from, end] = link.kind === 'wikilink' ? [link.from, link.to] : [link.targetFrom, link.targetTo]
    out = out.slice(0, from) + pictureWritten(link, to) + out.slice(end)
  }
  return out
}
