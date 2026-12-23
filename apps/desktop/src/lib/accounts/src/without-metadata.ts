const WEBP_PARTS = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L'])
const VP8X_METADATA = 0x0c
const FRAME_HEAD = 16
const JPEG_PARTS = new Set([0xe0, 0xee])
const JPEG_RESTARTS = new Set([0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7])
const PNG_SHOWN = ['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'pHYs']
const PNG_PARTS = new Set([...PNG_SHOWN, 'acTL', 'fcTL', 'fdAT'])
const GIF_LOOPS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0'])
const GIF_END = 0x3b
const named = (bytes: Uint8Array, at: number, length = 4) => String.fromCharCode(...bytes.subarray(at, at + length))
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
function joined(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, one) => sum + one.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
function chunk(name: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length + (body.length % 2))
  out.set(new TextEncoder().encode(name))
  viewOf(out).setUint32(4, body.length, true)
  out.set(body, 8)
  return out
}
function webpParts(bytes: Uint8Array): Uint8Array | null {
  const kept: Uint8Array[] = []
  for (let at = 0; at + 8 <= bytes.length;) {
    const name = named(bytes, at)
    const size = viewOf(bytes).getUint32(at + 4, true)
    let body: Uint8Array | null = bytes.slice(at + 8, at + 8 + size)
    if (body.length < size) return null
    at += 8 + size + (size % 2)
    if (!WEBP_PARTS.has(name)) continue
    if (name === 'VP8X') body[0] = (body[0] ?? 0) & ~VP8X_METADATA
    if (name === 'ANMF') {
      const frame = webpParts(body.subarray(FRAME_HEAD))
      body = frame && joined([body.subarray(0, FRAME_HEAD), frame])
    }
    if (!body) return null
    kept.push(chunk(name, body))
  }
  return joined(kept)
}
function gifParts(bytes: Uint8Array): Uint8Array | null {
  const colours = (flags = 0) => (flags & 0x80 ? 6 << (flags & 7) : 0)
  let at = 13 + colours(bytes[10])
  const kept = [bytes.subarray(0, at)]
  while (at < bytes.length && bytes[at] !== GIF_END) {
    const start = at
    const drawn = bytes[at] === 0x2c
    if (!drawn && bytes[at] !== 0x21) return null
    at += drawn ? 11 + colours(bytes[at + 9]) : 2
    for (let size = bytes[at]; size; size = bytes[at]) at += 1 + size
    at += 1
    if (at > bytes.length) return null
    const label = drawn ? 0 : bytes[start + 1]
    const loops = label === 0xff && GIF_LOOPS.has(named(bytes, start + 3, 11))
    if (drawn || label === 0xf9 || loops) kept.push(bytes.subarray(start, at))
  }
  return joined([...kept, new Uint8Array([GIF_END])])
}
function pngParts(bytes: Uint8Array): Uint8Array | null {
  const kept = [bytes.subarray(0, 8)]
  for (let at = 8; at + 12 <= bytes.length;) {
    const name = named(bytes, at + 4)
    const end = at + 12 + viewOf(bytes).getUint32(at)
    if (end > bytes.length) return null
    if (PNG_PARTS.has(name)) kept.push(bytes.subarray(at, end))
    if (name === 'IEND') return joined(kept)
    at = end
  }
  return null
}
function jpegParts(bytes: Uint8Array): Uint8Array | null {
  const goesOn = (at: number) => bytes[at] !== 0xff || bytes[at + 1] === 0 || JPEG_RESTARTS.has(bytes[at + 1] ?? 0)
  const kept = [bytes.subarray(0, 2)]
  for (let at = 2; bytes[at] === 0xff;) {
    const marker = bytes[at + 1] ?? 0
    if (marker === 0xd9) return joined([...kept, bytes.subarray(at, at + 2)])
    if (at + 4 > bytes.length) return null
    let end = at + 2 + viewOf(bytes).getUint16(at + 2)
    if (marker === 0xda) while (end < bytes.length && goesOn(end)) end += 1
    const colours = marker === 0xe2 && named(bytes, at + 4, 11) === 'ICC_PROFILE'
    if (marker < 0xe0 || JPEG_PARTS.has(marker) || colours) kept.push(bytes.subarray(at, end))
    at = end
  }
  return null
}
export function withoutMetadata(bytes: Uint8Array): Uint8Array | null {
  if (named(bytes, 0) === 'GIF8') return gifParts(bytes)
  if (bytes.length >= 12 && named(bytes, 0) === 'RIFF' && named(bytes, 8) === 'WEBP') {
    const parts = webpParts(bytes.subarray(12, 8 + viewOf(bytes).getUint32(4, true)))
    return parts && chunk('RIFF', joined([bytes.subarray(8, 12), parts]))
  }
  if (named(bytes, 1, 3) === 'PNG') return pngParts(bytes)
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? jpegParts(bytes) : null
}
