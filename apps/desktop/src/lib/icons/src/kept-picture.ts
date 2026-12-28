import { quietly } from '../../platform/src/api'
import { isKeptPicture } from '../../ui-kit/src/api'
import { sitePicture } from './site-set'

export type Painter = (src: string, size: number) => Promise<string | null>
type Pen = CanvasRenderingContext2D
export async function drawnAt(
  src: string,
  size: number,
  textOf: (pen: Pen) => string,
  settings?: CanvasRenderingContext2DSettings,
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image !== 'function') return null
  const image = new Image()
  image.src = src
  try {
    await image.decode()
  } catch (error: unknown) {
    quietly(error)
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const pen = canvas.getContext('2d', settings)
  if (!pen) return null
  const wide = image.naturalWidth || size
  const tall = image.naturalHeight || size
  const scale = Math.min(size / wide, size / tall)
  const width = wide * scale
  const height = tall * scale
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, (size - width) / 2, (size - height) / 2, width, height)
  try {
    return textOf(pen)
  } catch (error: unknown) {
    quietly(error)
    return null
  }
}
export async function firstKept(
  src: string,
  sizes: readonly number[],
  paint: Painter,
  keeps: (made: string) => boolean,
): Promise<string | null> {
  for (const size of sizes) {
    const made = await paint(src, size).catch(quietly)
    if (made && keeps(made)) return made
  }
  return null
}
const drawn: Painter = (src, size) => drawnAt(src, size, (pen) => pen.canvas.toDataURL('image/png'))
export const keptPicture = (src: string, paint: Painter = drawn): Promise<string | null> =>
  firstKept(src, [32, 24, 16], paint, isKeptPicture)
export async function keptSitePicture(site: string, paint: Painter = drawn): Promise<string | null> {
  const src = await sitePicture(site).catch(quietly)
  return !src ? null : keptPicture(src, paint)
}
