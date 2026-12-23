import { loadFor } from '@orden/markdown/engines'
import { numbered } from '@orden/markdown/paths'
import type { FoundLink } from '@orden/markdown/links'
import { buildBody, buildStyles, type HtmlOptions, renderNote } from './render'
import { prepareNote } from '../../fences/src/api'
import {
  pageSetupFor,
  paperInches,
  type PaperTwips,
  paperTwips,
  runningDate,
  chooseTarget,
  deliver,
  fileNameFor,
  pageWith,
  type Payload,
  printInFrame,
  withKeptPictures,
  writtenPdf,
  printingInstead,
  zipOf,
} from '../../files-out/src/api'
import { DEFAULT_PAGE_SETUP, type DialogAnswer } from '@orden/contracts'
import { nameOf, invoke, isDesktop, isKeptPicture } from '../../platform/src/api'
import { documentOf, picturesIn } from './document'
import { type Exportable, EXPORT_FORMATS, EXPORT_VARIANTS, extensionFor, TEXTPACK } from '../../export-formats/src/api'
import { toMarkdown } from './markdown'
import { isRemote, type Picture, readPictures, sourcesIn } from './pictures'
import { toPlainText } from './text'
import { bundleFiles, packEntries } from './textbundle'
import { attachmentsMissing, busy } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { type PdfPreview, previewOf } from './pdf-preview'

export interface Note {
  source: string
  name: string
  path: string | null
}
export interface RunOptions extends HtmlOptions {
  link?: (link: FoundLink) => string | null
  picturesWritten?: (source: string) => string
  background?: string
  now?: string
}
type Running = RunOptions & { missing: Set<string> }
const MOST_PIXELS = 16384
function labelFor(id: Exportable): string {
  const format = EXPORT_FORMATS.find((one) => one.id === id)
  if (format) return format.label
  const variant = EXPORT_VARIANTS.find((one) => one.id === id)
  return variant ? variant.label : id
}
const pageOf = async (note: Note, options: RunOptions, pictures?: readonly Picture[]) =>
  renderNote(note.source, note.name, options, pictures)
async function partsOf(note: Note, options: RunOptions) {
  const prepared = await prepareNote(note.source, options.scheme ?? 'light', options.readNote)
  const body = buildBody(note.source, { ...options, ...prepared })
  return { body, css: buildStyles(body, note.source, options) }
}
async function picturesOf(sources: readonly string[], options: Running): Promise<Picture[]> {
  const read = await readPictures(sources, options.resolveImage ?? ((src) => Promise.resolve(src)))
  const found = new Set(read.map((one) => one.src))
  for (const src of sources) if (!found.has(src)) options.missing.add(src)
  return read
}
const asPaper = (options: RunOptions) => ({ ...options, paper: options.scheme ?? 'light' })
function paperFor(note: Note, options: RunOptions, title: string): PaperTwips {
  const setup = pageSetupFor(note.source, options.page ?? DEFAULT_PAGE_SETUP)
  return paperTwips(setup, title, runningDate(note.source, options.date))
}
export async function pdfPreview(given: Note, options: RunOptions): Promise<PdfPreview> {
  const note = await withKept(given)
  await loadFor(note.source)
  const page = paperInches(pageSetupFor(note.source, options.page ?? DEFAULT_PAGE_SETUP))
  return previewOf(await pageOf(note, asPaper(options)), page)
}
async function exportPdf(note: Note, options: Running, answer: DialogAnswer | undefined): Promise<string | null> {
  const native = isDesktop && (await invoke<boolean>('pdf_supported').catch(() => false))
  const target = native ? await chooseTarget(note.name, 'pdf', 'PDF', answer) : null
  if (native && !target) return null
  const sheet = pageWith(await pageOf(note, asPaper(options), []), await picturesFor(note, options, true))
  const page = paperInches(pageSetupFor(note.source, options.page ?? DEFAULT_PAGE_SETUP))
  if (target) {
    const written = await writtenPdf(sheet, target, page)
    if (written !== false) return written && target
  }
  printingInstead(target, answer)
  await printInFrame(sheet, page)
  return fileNameFor(note.name, 'pdf')
}
async function exportPicture(
  id: 'jpg' | 'png',
  note: Note,
  options: Running,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const mime = id === 'png' ? 'image/png' : 'image/jpeg'
  const html = await pageOf(note, options, await picturesFor(note, options, true))
  const { toImages } = await import('./image')
  const pages = await toImages(html, {
    mime,
    scale: 2,
    background: options.background ?? '#ffffff',
    pageHeight: MOST_PIXELS,
  })
  const first = pages[0]
  if (!first) throw new Error('Nothing came out of that export')
  if (pages.length === 1) return deliver(note.name, id, labelFor(id), { bytes: first, mime }, answer)
  const file = fileNameFor(note.name, id)
  const files = pages.map((bytes, at) => ({ path: numbered(file, at + 1), body: bytes }))
  return deliver(note.name, id, labelFor(id), { files, folder: false }, answer)
}
export async function notePng(note: Note, options: RunOptions, width: number): Promise<Uint8Array | null> {
  const html = await pageOf(note, options, await picturesFor(note, { ...options, missing: new Set() }, true))
  const { toImages } = await import('./image')
  const [first] = await toImages(html, {
    mime: 'image/png',
    scale: 1,
    width,
    background: options.background ?? '#ffffff',
    pageHeight: MOST_PIXELS,
  })
  return first ?? null
}
async function picturesFor(note: Note, options: Running, whole: boolean): Promise<Picture[]> {
  if (!whole) return picturesOf(picturesIn(documentOf(note.source, note.name)), options)
  const html = await pageOf(note, { ...options, bare: true })
  return picturesOf(sourcesIn(html), options)
}
async function exportBundle(note: Note, options: Running, answer: DialogAnswer | undefined): Promise<string | null> {
  const pictures = await picturesFor(note, options, false)
  const files = bundleFiles(note.source, pictures, options.link ? { link: options.link } : {})
  if (isDesktop) {
    return deliver(note.name, 'textbundle', labelFor('textbundle'), { files, folder: true }, answer)
  }
  const bundle = fileNameFor(note.name, 'textbundle')
  const bytes = await zipOf(packEntries(bundle, files))
  return deliver(note.name, TEXTPACK, labelFor('textbundle'), { bytes, mime: 'application/octet-stream' }, answer)
}
async function exportMarkdownWithPictures(
  note: Note,
  options: Running,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const pictures = await picturesFor(note, options, false)
  const besideOf = (named: readonly Picture[]) =>
    bundleFiles(note.source, named, options.link ? { link: options.link } : {})
      .filter((file) => file.path !== 'info.json')
      .map((file) => (file.path === 'text.md' ? { ...file, path: fileNameFor(note.name, 'md') } : file))
  const beside = besideOf(pictures)
  if (isDesktop) {
    const relink = (landed: ReadonlyMap<string, string>) => {
      const moved = pictures.map((picture) => {
        const path = landed.get(`assets/${picture.name}`)
        return path ? { ...picture, name: nameOf(path) } : picture
      })
      const text = fileNameFor(note.name, 'md')
      return besideOf(moved).find((file) => file.path === text)?.body ?? ''
    }
    return deliver(note.name, 'md', labelFor('md-assets'), { files: beside, folder: false, relink }, answer)
  }
  const bytes = await zipOf(beside)
  return deliver(note.name, 'zip', labelFor('md-assets'), { bytes, mime: 'application/zip' }, answer)
}
type OneFile = Exclude<Exportable, 'pdf' | 'jpg' | 'png' | 'textbundle' | 'md-assets'>
async function payloadFor(id: OneFile, note: Note, options: Running): Promise<Payload> {
  switch (id) {
    case 'txt':
      return { text: toPlainText(documentOf(note.source, note.name)), mime: 'text/plain' }
    case 'md':
      return {
        text: toMarkdown(note.source, options.link ? { link: options.link } : {}),
        mime: 'text/markdown',
      }
    case 'html':
      return {
        pieces: pageWith(await pageOf(note, options, []), await picturesFor(note, options, true)),
      }
    case 'html-bare':
      return { text: await withKeptPictures(await pageOf(note, { ...options, bare: true })), mime: 'text/html' }
    case 'rtf': {
      const { toRtf } = await import('./rtf')
      const doc = documentOf(note.source, note.name)
      return {
        text: toRtf(doc, await picturesOf(picturesIn(doc), options), paperFor(note, options, doc.title)),
        mime: 'application/rtf',
      }
    }
    case 'docx': {
      const { toDocx } = await import('./docx')
      const doc = documentOf(note.source, note.name)
      const bytes = await toDocx(doc, await picturesOf(picturesIn(doc), options), paperFor(note, options, doc.title))
      return {
        bytes,
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }
    }
    case 'epub': {
      const { toEpub } = await import('./epub')
      const doc = documentOf(note.source, note.name)
      const { body, css } = await partsOf(note, options)
      const bytes = await toEpub({
        title: doc.title,
        author: doc.author,
        lang: doc.lang,
        identifier: `urn:orden:${encodeURIComponent(note.path ?? doc.title)}`,
        modified: (options.now ?? new Date().toISOString()).replace(/\.\d+Z$/, 'Z'),
        body,
        css,
        pictures: await picturesOf(sourcesIn(body), options),
      })
      return { bytes, mime: 'application/epub+zip' }
    }
  }
}
async function withKept(note: Note): Promise<Note> {
  if (note.path === null) return note
  const { withOwnKeys } = await import('@orden/scan/own-keys')
  const source = withOwnKeys(note.source, workspace.itemMeta.of(note.path))
  return source === note.source ? note : { ...note, source }
}
const WRITES_PICTURES = new Set<Exportable>(['md', 'textbundle', 'md-assets', 'docx', 'rtf'])
function picturesWrittenIn(note: Note, options: RunOptions): Note {
  const source = options.picturesWritten?.(note.source) ?? note.source
  return source === note.source ? note : { ...note, source }
}
const keepsPictures = (note: Note): boolean =>
  picturesIn(documentOf(note.source, note.name)).some((src) => isKeptPicture(src))
async function exported(
  id: Exportable,
  note: Note,
  options: Running,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  await loadFor(note.source)
  if (id === 'pdf') return exportPdf(note, options, answer)
  if (id === 'jpg' || id === 'png') return exportPicture(id, note, options, answer)
  const written = WRITES_PICTURES.has(id) ? picturesWrittenIn(note, options) : note
  if (id === 'textbundle') return exportBundle(written, options, answer)
  if (id === 'md-assets' || (id === 'md' && keepsPictures(written)))
    return exportMarkdownWithPictures(written, options, answer)
  const payload = await payloadFor(id, written, options)
  return deliver(note.name, extensionFor(id), labelFor(id), payload, answer)
}
const KEEPS_ADDRESSES = new Set<Exportable>(['pdf', 'html', 'md', 'textbundle', 'md-assets'])
export async function runExport(
  id: Exportable,
  given: Note,
  options: RunOptions,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const missing = new Set<string>()
  const out = await exported(id, await withKept(given), { ...options, missing }, answer)
  const gone = [...missing].filter((src) => !KEEPS_ADDRESSES.has(id) || !isRemote(src) || isKeptPicture(src))
  if (out !== null && gone.length) busy.failed(attachmentsMissing(gone.length))
  return out
}
