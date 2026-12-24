import { sayNotice } from '@orden/contracts'
import { pngOf } from './png-off'
import { type PaperAt, paperOf, sharpness } from './paper'

const UNDRAWN = 'that page could not be drawn'
export async function svgToPng(
  svg: string,
  width: number,
  height: number,
  paper: (() => Promise<ImageBitmap | null>) | null = null,
): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.decoding = 'sync'
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error(UNDRAWN))
      image.src = url
    })
    const sharp = sharpness(width, height, 2)
    const wide = Math.max(1, Math.round(width * sharp))
    const high = Math.max(1, Math.round(height * sharp))
    const png = await pngOf(wide, high, async (drawing) => {
      const under = paper ? await paper() : null
      if (paper) {
        drawing.fillStyle = '#ffffff'
        drawing.fillRect(0, 0, wide, high)
      }
      if (under) drawing.drawImage(under, 0, 0, wide, high)
      drawing.drawImage(image, 0, 0, wide, high)
    })
    if (!png) throw new Error(UNDRAWN)
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function paperUnder(at: PaperAt, number: number): Promise<ImageBitmap | null> {
  let paper = await paperOf(at, number)
  if (paper && !paper.image.width) paper = await paperOf(at, number)
  if (paper?.image.width) return paper.image
  sayNotice('The paper could not be read')
  return null
}
export async function paperPicture(at: PaperAt, number: number): Promise<string | null> {
  const image = await paperUnder(at, number)
  if (!image) return null
  const png = await pngOf(image.width, image.height, (drawing) => drawing.drawImage(image, 0, 0))
  return png && dataUrl(png)
}
const dataUrl = (png: Blob): Promise<string | null> =>
  new Promise((done) => {
    const reader = new FileReader()
    reader.onloadend = () => done(reader.result as string | null)
    reader.readAsDataURL(png)
  })
let measuring: CanvasRenderingContext2D | null = null
export function cssColour(colour: string): string {
  if (typeof document === 'undefined') return colour
  const ctx = (measuring ??= document.createElement('canvas').getContext('2d'))
  if (!ctx) return colour
  ctx.fillStyle = '#000000'
  ctx.fillStyle = colour
  return ctx.fillStyle
}
