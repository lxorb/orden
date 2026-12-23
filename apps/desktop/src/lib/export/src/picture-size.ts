import { type PaperTwips, TWIPS_PER_INCH } from '../../files-out/src/api'
import type { Span } from './document'
import type { Picture } from './pictures'

interface Size {
  width: number
  height: number
}
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
const reader = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
function pngSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 24) return null
  const png = reader(bytes)
  if (png.getUint32(0) !== 0x89504e47) return null
  return { width: png.getUint32(16), height: png.getUint32(20) }
}
function jpegSize(bytes: Uint8Array): Size | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const jpeg = reader(bytes)
  let at = 2
  while (at + 8 < bytes.length) {
    if (bytes[at] !== 0xff) {
      at++
      continue
    }
    const marker = bytes[at + 1] ?? 0
    if (JPEG_FRAMES.has(marker)) {
      return { width: jpeg.getUint16(at + 7), height: jpeg.getUint16(at + 5) }
    }
    if (marker === 0xff) at++
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) at += 2
    else at += 2 + Math.max(jpeg.getUint16(at + 2), 2)
  }
  return null
}
function gifSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 10) return null
  const gif = reader(bytes)
  return { width: gif.getUint16(6, true), height: gif.getUint16(8, true) }
}
function bmpSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 26) return null
  const bmp = reader(bytes)
  return { width: bmp.getInt32(18, true), height: Math.abs(bmp.getInt32(22, true)) }
}
const READERS: Record<string, (bytes: Uint8Array) => Size | null> = {
  'image/png': pngSize,
  'image/jpeg': jpegSize,
  'image/gif': gifSize,
  'image/bmp': bmpSize,
}
function pixelsOf({ bytes, mime }: Picture): Size | null {
  const size = READERS[mime]?.(bytes)
  return size && size.width > 0 && size.height > 0 ? size : null
}
export const TWIPS_PER_PIXEL = TWIPS_PER_INCH / 96
export const columnOf = ({ landscape, width, height, margin }: PaperTwips): number =>
  Math.max(TWIPS_PER_INCH / 2, (landscape ? height : width) - 2 * margin)
export const pictureWords = (span: Span): string => `[${span.text || 'picture'}]`
interface Drawn<Kind> {
  picture: Picture
  kind: Kind
  pixels: Size
  twips: Size
}
export function drawnPicture<Kind>(
  span: Span,
  pictures: ReadonlyMap<string, Picture>,
  kinds: Readonly<Record<string, Kind>>,
  column: number,
): Drawn<Kind> | null {
  const picture = pictures.get(span.picture ?? '')
  const kind = kinds[picture?.mime ?? '']
  const pixels = picture ? pixelsOf(picture) : null
  if (!picture || kind === undefined || !pixels) return null
  const ratio = pixels.height / pixels.width
  const width = span.width ?? (span.height ? span.height / ratio : (pixels.width * (span.zoom ?? 100)) / 100)
  const height = span.height ?? width * ratio
  const scale = Math.min(TWIPS_PER_PIXEL, column / width)
  const twips = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
  return { picture, kind, pixels, twips }
}
