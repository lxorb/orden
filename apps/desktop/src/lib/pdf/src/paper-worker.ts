import * as library from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as engine from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist'
import { decodesImages } from './engine'
import type { AwayAsked, AwaySaid } from './paper-away'

Object.assign(globalThis, { pdfjsWorker: engine })
const drawing = { filtered: false }
const filtersUsed = (): boolean => drawing.filtered
const plain = () => 'none'
const filter = (maps: unknown = true) => {
  if (maps) drawing.filtered = true
  return 'none'
}
class NoFilters {
  addFilter = (maps: unknown) => filter(maps ?? null)
  addAlphaFilter = () => filter()
  addLuminosityFilter = () => filter()
  addKnockoutFilter = () => filter()
  addHCMFilter = plain
  addHighlightHCMFilter = plain
  addSelectionHCMFilter = plain
  addSelectionFilter = plain
  createSelectionStyle = () => null
  destroy = () => undefined
}
const fonts = (globalThis as { fonts?: unknown }).fonts
const owner = {
  fonts,
  createElement: () => new OffscreenCanvas(1, 1),
}
const docs = new Map<number, PDFDocumentLoadingTask>()
const running = new Map<number, RenderTask>()
const dropped = new Set<number>()
let line: Promise<unknown> = Promise.resolve()
function open(doc: number, bytes: ArrayBuffer) {
  const task = library.getDocument({
    data: new Uint8Array(bytes),
    ownerDocument: owner,
    FilterFactory: NoFilters,
    isOffscreenCanvasSupported: true,
    isImageDecoderSupported: decodesImages(navigator.userAgent),
    disableFontFace: !fonts,
    useWorkerFetch: false,
  } as unknown as Parameters<typeof library.getDocument>[0])
  docs.set(doc, task)
}
function close(doc: number) {
  const held = docs.get(doc)
  docs.delete(doc)
  void held?.destroy().catch(() => undefined)
}
async function draw(asked: Extract<AwayAsked, { kind: 'draw' }>): Promise<ImageBitmap | null> {
  const { id, scale, offsetX, offsetY } = asked
  const held = docs.get(asked.doc)
  if (!held || dropped.has(id)) return null
  const page = await (await held.promise).getPage(asked.number)
  try {
    const sheet = new OffscreenCanvas(asked.width, asked.height)
    const context = sheet.getContext('2d')
    if (!context) return null
    drawing.filtered = false
    const task = page.render({
      canvas: sheet as unknown as HTMLCanvasElement,
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport: page.getViewport({ scale, offsetX, offsetY }),
    })
    running.set(id, task)
    await task.promise
    return dropped.has(id) || filtersUsed() ? null : sheet.transferToImageBitmap()
  } finally {
    running.delete(id)
    page.cleanup()
  }
}
self.onmessage = (event: MessageEvent<AwayAsked>) => {
  const asked = event.data
  switch (asked.kind) {
    case 'open':
      open(asked.doc, asked.bytes)
      return
    case 'close':
      close(asked.doc)
      return
    case 'drop':
      dropped.add(asked.id)
      running.get(asked.id)?.cancel()
      return
    case 'draw':
      line = line
        .then(() => draw(asked))
        .catch(() => null)
        .then((image) => {
          dropped.delete(asked.id)
          self.postMessage({ id: asked.id, image } satisfies AwaySaid, { transfer: image ? [image] : [] })
        })
  }
}
