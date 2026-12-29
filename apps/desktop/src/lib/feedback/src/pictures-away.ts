import { drawable, quietly } from '../../platform/src/api'
import { Asking } from '../../asking/src/api'
import { dataUrlOf, type Drawing, pageSheet, type Picture, redrawn, sheetDrawing } from './feedback-pictures'

const worker = new Asking<string>(() => new Worker(new URL('./picture-worker.ts', import.meta.url), { type: 'module' }))
let turn: Promise<unknown> = Promise.resolve()
let made = 0
async function drawnHere(file: Blob, drawing: Drawing): Promise<string | null> {
  const drawn = await redrawn(file, drawing)
  return drawn && dataUrlOf(drawn.blob, drawn.type)
}
const drawnAway = async (file: Blob) => (await worker.ask({ file })) ?? drawnHere(file, sheetDrawing(pageSheet))
export function pictureOf(given: Blob, drawing?: Drawing): Promise<Picture | null> {
  const drawn = turn
    .then(() => drawable(given))
    .then((file) => (drawing ? drawnHere(file, drawing) : drawnAway(file)))
  turn = drawn.catch(quietly)
  return drawn.then((dataUrl) => {
    if (!dataUrl) return null
    made++
    return { id: `picture-${String(made)}`, dataUrl, preview: dataUrl }
  })
}
