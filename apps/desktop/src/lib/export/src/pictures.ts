import { diskName } from '@orden/markdown/disk-names'
import { decodeTarget } from '@orden/markdown/links'
import { sourcesOf } from '@orden/markdown/sources'
import { mimeOfPath, parseDataUri } from '../../platform/src/api'
import { claimName, readPicture, type Resolve } from '../../files-out/src/api'

export interface Picture {
  src: string
  name: string
  mime: string
  bytes: Uint8Array
}
const SUFFIXES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/tiff': 'tiff',
}
export function isRemote(src: string): boolean {
  return /^([a-z][a-z0-9+.-]*:)?\/\//i.test(src)
}
export function mimeOf(src: string, fallback = 'image/png'): string {
  const found = mimeOfPath(src)
  return found?.startsWith('image/') ? found : fallback
}
export const suffixFor = (mime: string): string => SUFFIXES[mime] ?? 'png'
const MEDIA_TYPE = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$/
function declaredMime(value: string | null | undefined): string | null {
  const type = value?.split(';')[0]?.trim() ?? ''
  return type.startsWith('image/') && MEDIA_TYPE.test(type) ? type : null
}
function baseName(src: string): string {
  const path = src.split(/[?#]/)[0] ?? src
  const last =
    decodeTarget(path)
      .split(/[\\/:]/)
      .pop() ?? ''
  return /^\.*$/.test(last) ? '' : last
}
export const itself: Resolve = (src) => Promise.resolve(src)
export async function readPictures(sources: readonly string[], resolve: Resolve = itself): Promise<Picture[]> {
  const read = await Promise.all(
    sources.map(async (src): Promise<Omit<Picture, 'name'> | null> => {
      const inline = await Promise.resolve(src)
        .then(parseDataUri)
        .catch(() => null)
      if (inline) return { src, ...inline, mime: declaredMime(inline.mime) ?? mimeOf(src) }
      const picture = await readPicture(src, resolve)
      if (!picture) return null
      return {
        src,
        mime: declaredMime(picture.type) ?? mimeOf(src),
        bytes: new Uint8Array(await picture.arrayBuffer()),
      }
    }),
  )
  const taken = new Set<string>()
  return read
    .filter((one): one is Omit<Picture, 'name'> => one !== null)
    .map((one) => {
      const named = baseName(one.src)
      const wanted = /\.[a-z0-9]+$/i.test(named) ? diskName(named) : `picture.${suffixFor(one.mime)}`
      return { ...one, name: claimName(wanted, taken) }
    })
}
export const sourcesIn = (html: string): string[] => sourcesOf(html, (src) => !src.startsWith('data:'))
