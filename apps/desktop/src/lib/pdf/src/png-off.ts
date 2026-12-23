import { Asking } from './asking'
import { sheetOf } from './pages'

type Drawing = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
const worker = new Asking<{ id: number; image: Blob | null }>(
  () => new Worker(new URL('./png-worker.ts', import.meta.url), { type: 'module' }),
)
export async function pngOf(
  width: number,
  height: number,
  draw: (on: Drawing) => Promise<void> | void,
): Promise<Blob | null> {
  const sheet = sheetOf(width, height)
  const drawing = sheet?.getContext('2d')
  if (!sheet || !drawing) return null
  await draw(drawing)
  if (!('transferToImageBitmap' in sheet)) return new Promise((done) => sheet.toBlob(done, 'image/png'))
  const picture = sheet.transferToImageBitmap()
  const png = await worker.ask({ picture }, [picture])
  if (png) return png
  await draw(drawing)
  return sheet.convertToBlob({ type: 'image/png' })
}
