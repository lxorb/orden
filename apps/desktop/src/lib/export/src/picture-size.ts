import type { Size } from './document'
import type { Picture } from './pictures'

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
export function pixelsOf({ bytes, mime }: Picture): Size | null {
  const size = READERS[mime]?.(bytes)
  return size && size.width > 0 && size.height > 0 ? size : null
}
