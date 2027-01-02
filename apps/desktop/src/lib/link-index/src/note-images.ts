import { type Into, pathOf, reachOf } from '@orden/contracts'
import type { PictureResolver } from '@orden/markdown'
import { decodeTarget, encodeTarget } from '@orden/markdown/links'
import {
  folderOf,
  imagePath,
  isRemote,
  type PicturePlace,
  picturePlace,
  relativePath,
  shownIn,
  urlAfarToo,
} from '../../platform/src/api'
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
export function placeOfPicture(src: string, from: Into, source: string, wikilink = false): PicturePlace {
  const path = picturePath(src, from, source, wikilink)
  return path ? { at: 'file', path } : picturePlace(src, imagePath(src, pathOf(from), source, links.topOf(from)))
}
export const notePicture = (src: string, from: Into, source: string, wikilink = false): string =>
  shownIn(reachOf(from), urlAfarToo(placeOfPicture(src, from, source, wikilink), src))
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
