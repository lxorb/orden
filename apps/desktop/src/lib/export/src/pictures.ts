import { decodeTarget } from '@orden/markdown/links'
import { sourcesOf } from '@orden/markdown/sources'
import {
  assetPath,
  fileBytes,
  mimeOfPath,
  parseDataUri,
  pictureBytes,
  toBase64,
  isReserved,
} from '../../platform/src/api'
import { claimName, swapSources } from '../../files-out/src/api'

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
async function remoteBytes(src: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const picture = await pictureBytes(src).catch(() => null)
  const buffer = await picture?.arrayBuffer().catch(() => null)
  if (!picture || !buffer) return null
  return { mime: declaredMime(picture.type) ?? mimeOf(src), bytes: new Uint8Array(buffer) }
}
export type Resolve = (src: string) => Promise<string | null>
export async function readPictures(sources: readonly string[], resolve?: Resolve): Promise<Picture[]> {
  const read = await Promise.all(
    sources.map(async (src): Promise<Omit<Picture, 'name'> | null> => {
      const inline = await Promise.resolve(src)
        .then(parseDataUri)
        .catch(() => null)
      if (inline) return { src, ...inline, mime: declaredMime(inline.mime) ?? mimeOf(src) }
      if (isRemote(src) && assetPath(src) === null) {
        const fetched = await remoteBytes(src)
        return fetched ? { src, ...fetched } : null
      }
      const path = resolve ? await resolve(src) : null
      if (path === null) return null
      const bytes = await fileBytes(path).catch(() => null)
      return bytes?.length ? { src, mime: mimeOf(src), bytes } : null
    }),
  )
  const taken = new Set<string>()
  return read
    .filter((one): one is Omit<Picture, 'name'> => one !== null)
    .map((one) => {
      const named = baseName(one.src)
      const usable = /\.[a-z0-9]+$/i.test(named) && !isReserved(named)
      const wanted = usable ? named : `picture.${suffixFor(one.mime)}`
      return { ...one, name: claimName(wanted, taken) }
    })
}
export const inlinePictures = (html: string, pictures: readonly Picture[]): string =>
  swapSources(html, new Map(pictures.map((one) => [one.src, `data:${one.mime};base64,${toBase64(one.bytes)}`])))
export const sourcesIn = (html: string): string[] => sourcesOf(html, (src) => !src.startsWith('data:'))
