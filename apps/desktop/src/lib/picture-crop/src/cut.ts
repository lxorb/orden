import type { CropBox } from '../../ui-controls/src/api'

const MOST_ON_IOS = 4096 * 4096
const QUALITY = 0.95
export function wholePixels(box: CropBox): CropBox {
  const left = Math.round(box.left)
  const top = Math.round(box.top)
  return {
    left,
    top,
    width: Math.max(1, Math.round(box.left + box.width) - left),
    height: Math.max(1, Math.round(box.top + box.height) - top),
  }
}
async function drawn(image: HTMLImageElement, box: CropBox, type: string, scale: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(box.width * scale)
  canvas.height = Math.floor(box.height * scale)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(image, box.left, box.top, box.width, box.height, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, type, QUALITY)
  })
  canvas.width = 0
  return blob
}
export async function cut(image: HTMLImageElement, box: CropBox, type: string | null): Promise<Blob> {
  const kept = type === 'image/jpeg' || type === 'image/webp' ? type : 'image/png'
  const made =
    (await drawn(image, box, kept, 1)) ??
    (await drawn(image, box, kept, Math.min(1, Math.sqrt(MOST_ON_IOS / (box.width * box.height)))))
  if (!made) throw new Error('that did not work')
  return made
}
