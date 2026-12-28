import { quietly } from '../../platform/src/api'
import { isKeptMask, MASKED } from '../../ui-kit/src/api'
import { drawnAt, firstKept, type Painter } from './kept-picture'
import { silhouette } from './silhouette'
import { sitePicture } from './site-set'

export { silhouette }

const masked: Painter = (src, size) =>
  drawnAt(
    src,
    size,
    (pen) => {
      const shape = silhouette(pen.getImageData(0, 0, size, size).data, size)
      const ink = pen.createImageData(size, size)
      for (let at = 0; at < shape.length; at++) ink.data[at * 4 + 3] = shape[at] ?? 0
      pen.putImageData(ink, 0, 0)
      return `${MASKED}${pen.canvas.toDataURL('image/png')}`
    },
    { willReadFrequently: true },
  )
export const keptMask = (src: string, mask: Painter = masked): Promise<string | null> =>
  firstKept(src, [48, 32, 24], mask, isKeptMask)
export async function keptSiteMask(site: string): Promise<string | null> {
  const src = await sitePicture(site).catch(quietly)
  return !src ? null : keptMask(src)
}
