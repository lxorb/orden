import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from './pdf-worker?worker&url'
import { door } from '@orden/markdown/door'
import { fileBytes, forReader, mark, type Reached, samePath, sha256, whenQuiet, quietly } from '../../platform/src/api'
import { PDF_TO_CSS } from './pages'
import { decodesImages } from './engine'

type Library = typeof import('pdfjs-dist')
export const pdfjs: () => Promise<Library> = door(() =>
  import('pdfjs-dist/legacy/build/pdf.mjs').then((library) => {
    library.GlobalWorkerOptions.workerSrc = workerUrl
    return library
  }),
)
const LENT_FOR = 10_000
let shared: InstanceType<Library['PDFWorker']> | null = null
let users = 0
const ending = whenQuiet(() => {
  if (users || !shared) return
  shared.destroy()
  shared = null
  mark('pdf worker ended')
}, LENT_FOR)
function workerOf(library: Library): InstanceType<Library['PDFWorker']> {
  ending.cancel()
  if (shared && !shared.destroyed) return shared
  const made = new library.PDFWorker()
  shared = made
  mark('pdf worker started')
  made.promise.catch((error: unknown) => {
    quietly(error)
    if (shared === made) shared = null
  })
  return made
}
export function warmPdf(): void {
  void pdfjs()
    .then((library) => {
      workerOf(library)
      if (!users) ending()
    })
    .catch(quietly)
}
export function loading(library: Library, data: Uint8Array) {
  const task = library.getDocument({ data, isImageDecoderSupported: decodesImages(), worker: workerOf(library) })
  const destroy = task.destroy.bind(task)
  let held = true
  users += 1
  const release = () => {
    if (!held) return
    held = false
    users -= 1
    if (!users) ending()
  }
  task.promise.catch(release)
  task.destroy = () => destroy().finally(release)
  return task
}
export interface OpenPdf {
  doc: PDFDocumentProxy
  hash: string
  close: () => Promise<void>
}
let lent: { path: string; opened: OpenPdf } | null = null
let rewritten = 0
const unlent = whenQuiet(() => lend(null), LENT_FOR)
function lend(next: typeof lent) {
  void lent?.opened.close().catch(quietly)
  lent = next
  unlent.cancel()
  if (next) unlent()
}
export function lentMoved(from: string, to: string) {
  if (lent?.path === from) lent.path = to
}
export function lentRewritten(path: string) {
  rewritten += 1
  if (lent && samePath(lent.path, path)) lend(null)
}
export async function openDocument(path: Reached): Promise<OpenPdf> {
  if (lent?.path === path) {
    const { opened } = lent
    lent = null
    unlent.cancel()
    return opened
  }
  const [library, data] = await Promise.all([pdfjs(), fileBytes(path)])
  return await opening(library, data)
}
const UNREADABLE = new Set(['InvalidPDFException', 'PasswordException'])
export const unreadable = (error: unknown): boolean => error instanceof Error && UNREADABLE.has(error.name)
export const openBytes = async (data: Uint8Array): Promise<OpenPdf> => await opening(await pdfjs(), data)
async function opening(library: Library, data: Uint8Array): Promise<OpenPdf> {
  const hash = await sha256(data)
  const task = loading(library, data)
  const doc = await task.promise
  return { doc, hash, close: () => task.destroy() }
}
const AT_ONCE = 200
export async function pageSizes(from: string | Uint8Array): Promise<{ width: number; height: number }[]> {
  const before = rewritten
  const opened = await (typeof from === 'string' ? openDocument(forReader(from)) : openBytes(from.slice()))
  try {
    const sizes = await sizesOf(opened.doc)
    if (typeof from === 'string' && rewritten === before) lend({ path: from, opened })
    return sizes
  } finally {
    if (lent?.opened !== opened) await opened.close().catch(quietly)
  }
}
async function sizesOf(doc: PDFDocumentProxy): Promise<{ width: number; height: number }[]> {
  const sizes: { width: number; height: number }[] = []
  for (let from = 1; from <= doc.numPages; from += AT_ONCE) {
    const numbers = Array.from({ length: Math.min(AT_ONCE, doc.numPages - from + 1) }, (_unused, at) => from + at)
    for (const page of await Promise.all(numbers.map((one) => doc.getPage(one)))) {
      const view = page.getViewport({ scale: PDF_TO_CSS })
      sizes.push({ width: Math.round(view.width), height: Math.round(view.height) })
      page.cleanup()
    }
  }
  return sizes
}
