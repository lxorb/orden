import { loadFor } from '@orden/markdown/engines'
import { numbered } from '@orden/markdown/paths'
import { buildBody, buildStyles, type HtmlOptions, renderNote } from './render'
import { prepareNote } from '../../fences/src/api'
import {
  type Carried,
  carriedBy,
  pageSetupFor,
  paperInches,
  paperTwips,
  pdfOut,
  printSheet,
  runningDate,
  deliver,
  fileNameFor,
  type Payload,
  type Resolve,
  type Sheet,
  sheetWith,
  wholeSheet,
} from '../../files-out/src/api'
import { DEFAULT_PAGE_SETUP, type DialogAnswer, type Into, pathOf } from '@orden/contracts'
import { nameOf, isKeptPicture, isRemote } from '../../platform/src/api'
import { aboutOf, documentOf, picturesIn } from './document'
import { type Exportable, formatOf, TEXTPACK } from '../../export-formats/src/api'
import { type FileOf, linksWritten, toMarkdown } from './markdown'
import { itself, type Picture, readPictures, sourcesIn } from './pictures'
import { toPlainText } from './text'
import { bundleFiles, noteFiles } from './textbundle'
import { attachmentsMissing, busy } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'
import { type PdfPreview, previewOf } from './pdf-preview'
import type { PageLook } from '../../theme/src/api'

export interface Note {
  source: string
  name: string
  path: Into
}
export interface RunOptions extends HtmlOptions {
  policy: string
  resolveImage?: Resolve
  link?: FileOf
  picturesWritten?: (source: string) => string
  printed?: PageLook
  background?: string
  now?: string
}
type Running = RunOptions & { missing: Set<string> }
const MOST_PIXELS = 16384
const setupOf = (note: Note, options: RunOptions) => pageSetupFor(note.source, options.page ?? DEFAULT_PAGE_SETUP)
const inchesOf = (note: Note, options: RunOptions) => paperInches(setupOf(note, options))
async function readied(given: Note): Promise<Note> {
  const { withOwnKeys } = await import('@orden/scan/own-keys')
  const path = pathOf(given.path)
  const source = path === null ? given.source : withOwnKeys(given.source, workspace.itemMeta.of(path))
  await loadFor(source)
  return { ...given, source }
}
async function sheetOf(note: Note, options: RunOptions, carried?: Carried): Promise<Required<Sheet>> {
  const html = await renderNote(note.source, note.name, options)
  const sheet = await sheetWith(html, options.resolveImage ?? itself, carried)
  return { ...sheet, page: inchesOf(note, options) }
}
async function fullSheet(note: Note, options: Running): Promise<Required<Sheet>> {
  const sheet = await sheetOf(note, options, carriedBy(options.policy))
  for (const src of sheet.missing) options.missing.add(src)
  return sheet
}
export async function pdfPreview(given: Note, options: RunOptions): Promise<PdfPreview> {
  const note = await readied(given)
  const page = await wholeSheet(await sheetOf(note, options))
  return previewOf(await page.text(), inchesOf(note, options))
}
export async function printNoteSheet(given: Note, options: RunOptions): Promise<void> {
  await printSheet(await sheetOf(await readied(given), { ...options, ...options.printed }))
}
async function pictured(note: Note, options: Running, mime: string, size: { scale: number; width?: number }) {
  const page = await wholeSheet(await fullSheet(note, options))
  const { toImages } = await import('./image')
  const background = options.background ?? '#ffffff'
  return toImages(await page.text(), { mime, ...size, background, pageHeight: MOST_PIXELS })
}
export async function notePng(given: Note, options: RunOptions, width: number): Promise<Uint8Array | null> {
  const note = await readied(given)
  const [first] = await pictured(note, { ...options, missing: new Set() }, 'image/png', { scale: 1, width })
  return first ?? null
}
async function picturesOf(sources: readonly string[], options: Running): Promise<Picture[]> {
  const read = await readPictures(sources, carriedBy(options.policy), options.resolveImage)
  const found = new Set(read.map((one) => one.src))
  for (const src of sources) if (!found.has(src)) options.missing.add(src)
  return read
}
async function documentParts(note: Note, options: Running) {
  const doc = documentOf(note.source, note.name)
  const pictures = await picturesOf(picturesIn(doc), options)
  const paper = paperTwips(setupOf(note, options), doc.title, runningDate(note.source, options.date))
  return [doc, pictures, paper] as const
}
function relinked(note: Note, pictures: readonly Picture[], options: RunOptions, landed: ReadonlyMap<string, string>) {
  const moved = pictures.map((picture) => {
    const path = landed.get(`assets/${picture.name}`)
    return path ? { ...picture, name: nameOf(path) } : picture
  })
  return noteFiles('', note.source, moved, options)[0]?.body ?? ''
}
async function payloadFor(id: Exclude<Exportable, 'pdf'>, note: Note, options: Running): Promise<Payload> {
  switch (id) {
    case 'txt':
      return { text: toPlainText(documentOf(note.source, note.name)), mime: 'text/plain' }
    case 'md':
      return { text: toMarkdown(note.source, options), mime: 'text/markdown' }
    case 'textbundle': {
      const [, pictures] = await documentParts(note, options)
      return { files: bundleFiles(note.source, pictures, options), pack: TEXTPACK }
    }
    case 'md-assets': {
      const [, pictures] = await documentParts(note, options)
      const files = noteFiles(fileNameFor(note.name, 'md'), note.source, pictures, options)
      return { files, relink: (landed) => relinked(note, pictures, options, landed) }
    }
    case 'html':
      return { pieces: await wholeSheet(await fullSheet(note, { ...options, paper: options.printed })) }
    case 'html-bare':
      return { pieces: await wholeSheet(await sheetOf(note, { ...options, bare: true }, 'kept')) }
    case 'jpg':
    case 'png': {
      const mime = id === 'png' ? 'image/png' : 'image/jpeg'
      const [first, ...more] = await pictured(note, options, mime, { scale: 2 })
      if (!first) throw new Error('Nothing came out of that export')
      if (!more.length) return { bytes: first, mime }
      const file = fileNameFor(note.name, id)
      return { files: [first, ...more].map((body, at) => ({ path: numbered(file, at + 1), body })) }
    }
    case 'rtf': {
      const { toRtf } = await import('./rtf')
      return { text: toRtf(...(await documentParts(note, options))), mime: 'application/rtf' }
    }
    case 'docx': {
      const { toDocx } = await import('./docx')
      return {
        bytes: await toDocx(...(await documentParts(note, options))),
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }
    }
    case 'epub': {
      const { toEpub } = await import('./epub')
      const about = aboutOf(note.source, note.name)
      const { scheme = 'light' } = options
      const prepared = await prepareNote(note.source, scheme, options.readNote, {
        pictures: carriedBy(options.policy) === 'all',
      })
      const body = buildBody(note.source, { ...options, ...prepared })
      const bytes = await toEpub({
        ...about,
        identifier: `urn:orden:${encodeURIComponent(pathOf(note.path) ?? about.title)}`,
        modified: options.now ?? new Date().toISOString(),
        body,
        scheme,
        css: buildStyles(body, note.source, options),
        pictures: await picturesOf(sourcesIn(body), options),
      })
      return { bytes, mime: 'application/epub+zip' }
    }
  }
}
const WRITES_PICTURES = new Set<Exportable>(['md', 'textbundle', 'md-assets', 'docx', 'rtf'])
const MARKDOWN = new Set<Exportable>(['md', 'textbundle', 'md-assets'])
const KEEPS_ADDRESSES = new Set<Exportable>(['pdf', 'html', 'md', 'textbundle', 'md-assets'])
const keepsPictures = (note: Note): boolean => picturesIn(documentOf(note.source, note.name)).some(isKeptPicture)
async function written(id: Exportable, note: Note, options: Running, answer: DialogAnswer | undefined) {
  if (id === 'pdf') return pdfOut(note.name, answer, () => fullSheet(note, options))
  const as = id === 'md' && keepsPictures(note) ? 'md-assets' : id
  const { extension = as, label = as } = formatOf(as) ?? {}
  return deliver(note.name, extension, label, await payloadFor(as, note, options), answer)
}
export async function runExport(
  id: Exportable,
  given: Note,
  options: RunOptions,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const missing = new Set<string>()
  const read = await readied(given)
  const pictured = (WRITES_PICTURES.has(id) ? options.picturesWritten?.(read.source) : null) ?? read.source
  const source = MARKDOWN.has(id) ? pictured : linksWritten(pictured, options.link)
  const out = await written(id, { ...read, source }, { ...options, missing }, answer)
  const gone = [...missing].filter((src) => !KEEPS_ADDRESSES.has(id) || !isRemote(src) || isKeptPicture(src))
  if (out !== null && gone.length) busy.failed(attachmentsMissing(gone.length))
  return out
}
