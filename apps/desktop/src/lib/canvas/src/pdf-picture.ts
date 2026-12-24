import type { PDFDocumentProxy } from 'pdfjs-dist'
import { drawScale, PDF_TO_CSS } from '../../pdf/src/api'

export async function pdfPicture(doc: PDFDocumentProxy, number: number) {
  const page = await doc.getPage(number)
  const { width, height } = page.getViewport({ scale: PDF_TO_CSS })
  const viewport = page.getViewport({ scale: PDF_TO_CSS * drawScale(width, height, 2) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  const canvasContext = canvas.getContext('2d')
  if (canvasContext) await page.render({ canvas, canvasContext, viewport }).promise
  page.cleanup()
  const png = canvasContext && (await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png')))
  return png && { png, width: Math.round(width), height: Math.round(height) }
}
