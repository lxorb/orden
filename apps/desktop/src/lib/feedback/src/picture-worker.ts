import { answering } from '../../asking/src/api'
import { dataUrlOf, offscreenSheet, redrawn, sheetDrawing } from './feedback-pictures'

answering(async ({ file }: { file: Blob }) => {
  const drawn = await redrawn(file, sheetDrawing(offscreenSheet))
  return drawn && dataUrlOf(drawn.blob, drawn.type)
})
