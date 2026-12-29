import { drawable } from '../../platform/src/api'
import { withoutMetadata } from './without-metadata'

const SMALL = 96
const LARGE = 512
const MOST_BYTES = 100 * 1024
const LONGEST = 2048
export interface Encoded {
  bytes: ArrayBuffer
  type: 'image/webp' | 'image/jpeg'
}
export interface Square {
  left: number
  top: number
  side: number
}
export function turned(width: number, height: number, turns: number): [number, number] {
  return turns % 2 === 0 ? [width, height] : [height, width]
}
export async function decode(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(await drawable(file), { imageOrientation: 'from-image' })
}
function blank(width: number, height: number) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas')
  return { canvas, context }
}
export function prepared(picture: ImageBitmap, turns: number): HTMLCanvasElement {
  const shrink = Math.min(1, LONGEST / Math.max(picture.width, picture.height))
  const width = Math.round(picture.width * shrink)
  const height = Math.round(picture.height * shrink)
  const [outWidth, outHeight] = turned(width, height, turns)
  const { canvas, context } = blank(outWidth, outHeight)
  context.translate(outWidth / 2, outHeight / 2)
  context.rotate((turns % 4) * (Math.PI / 2))
  context.drawImage(picture, -width / 2, -height / 2, width, height)
  return canvas
}
export async function faceFrom(picture: HTMLCanvasElement, square: Square): Promise<{ s: Encoded; l: Encoded }> {
  const [s, l] = await Promise.all([SMALL, LARGE].map((size) => encodedSmall(drawn(picture, square, size))))
  if (!s || !l) throw new Error('no picture')
  return { s, l }
}
function drawn(picture: HTMLCanvasElement, square: Square, size: number): HTMLCanvasElement {
  const { canvas, context } = blank(size, size)
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, square.left, square.top, square.side, square.side, 0, 0, size, size)
  return canvas
}
async function encodedSmall(canvas: HTMLCanvasElement): Promise<Encoded> {
  for (const quality of [0.9, 0.82, 0.74, 0.66, 0.58, 0.5]) {
    const webp = await blobOf(canvas, 'image/webp', quality)
    const kept = webp?.type === 'image/webp' ? webp : await blobOf(canvas, 'image/jpeg', quality)
    if (!kept) break
    const bytes = withoutMetadata(new Uint8Array(await kept.arrayBuffer()))
    if (!bytes) throw new Error('no picture')
    if (bytes.byteLength > MOST_BYTES) continue
    return { bytes: bytes.slice().buffer, type: kept === webp ? 'image/webp' : 'image/jpeg' }
  }
  throw new Error('that picture is too big')
}
function blobOf(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((done) => {
    canvas.toBlob(done, type, quality)
  })
}
