import { type Into, pathOf, type Reach, reachOf, unawaited } from '@orden/contracts'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { lentRewritten, type OpenPdf, openBytes, openDocument, unreadable } from './document'
import { matrixOf, type Transform } from './highlights'
import { byWord, layLines } from './lines'
import { type PaperLink, paperOfDest, placed, pointingIn } from './links'
import { type PdfHeading, readOutline } from './outline'
import { inEveryWindow } from './sheets.svelte'
import { PDF_TO_CSS, sheetOf } from './pages'
import { foldedOf } from '@orden/scan/search/find'
import { runsOfItems, textOfPage } from './find'
import type { AwayDraw } from './paper-away'
import {
  fileBytes,
  fileThere,
  foldedPath,
  forReader,
  pathKey,
  placesOf,
  quietly,
  reachedAt,
  samePath,
  mark,
  whenQuiet,
  withinSpace,
} from '../../platform/src/api'
import { repaints } from '../../repaints/src/api'
import { isPagesTarget, isPdfTarget } from '@orden/markdown/links'
import { paperOf as ownPaper } from '@orden/markdown/pages'
import { SvelteMap } from 'svelte/reactivity'

const paperAway = () =>
  typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ? null : import('./paper-away')
const SCALE = 2
const ROUGH = 0.5
const SHARP = 4
const DENSITIES = [ROUGH, SCALE, SHARP]
const MOST_PIXELS = 16 * 1024 * 1024
const CLOSE_PIXELS = 64 * 1024 * 1024
const KEPT = 24
const SIDE = 16384
const KEPT_PIXELS = 64 * 1024 * 1024
const UNHELD_FOR = 10_000
export function paperPlaces({ file, note: from, root, card }: PaperAt): string[] {
  const note = pathOf(from)
  const named = placesOf(file, note, root).map(foldedPath).filter(reachOf(from))
  if (card || !named.length || !note || !isPagesTarget(note)) return named
  const own = ownPaper(note)
  return [own, ...named.filter((one) => !samePath(one, own))]
}
export interface Paper {
  image: ImageBitmap
  width: number
  height: number
}
interface Opened {
  pdf: OpenPdf
  path: string | null
  bytes: () => Promise<Uint8Array>
}
interface Held {
  key: string
  open: Promise<Opened>
  opened: boolean
  away?: Promise<number | null>
  drawn: Map<string, Drawing>
  texts: Map<number, Promise<string>>
  reads: number
  unheld: ReturnType<typeof whenQuiet>
}
interface Drawing {
  one: Held
  key: string
  number: number
  density: number
  aside: boolean
  wanted: number
  pixels: number
  stop: AbortController
  paper: Promise<Paper | null>
  settle: (paper: Paper | null) => void
}
const held = new Map<string, Held>()
const holders = new Map<string, Set<symbol>>()
const queue: Drawing[] = []
let pumping = false
export interface PaperAt {
  file: string
  note: Into
  root: string | null
  card: boolean
}
export const paperInReach = async (at: PaperAt, reach: Reach): Promise<boolean> =>
  (
    await Promise.all(
      paperPlaces(at).map(
        async (one) => (await reachedAt(reach, one)) !== null || (reach(one) && !(await fileThere(one))),
      ),
    )
  ).every(Boolean)
const keyOf = (at: PaperAt): string =>
  typeof at.note === 'object' && !at.card ? `#${at.note.shared}` : paperPlaces(at).join('\n')
export function sharpness(width: number, height: number, wanted: number): number {
  return Math.min(wanted, SIDE / Math.max(width, height, 1))
}
export function drawScale(width: number, height: number, density: number): number {
  const area = width * height * density * density
  return sharpness(width, height, area > MOST_PIXELS ? density * Math.sqrt(MOST_PIXELS / area) : density)
}
class DamagedFile extends Error {}
export const PAPER_WAITS = { first: 5_000, most: 300_000 }
export const densityFor = (onScreen: number): number => DENSITIES.find((one) => onScreen <= one) ?? SHARP
function heldOf(at: PaperAt): Held | null {
  const key = keyOf(at)
  if (!key) return null
  const known = held.get(key)
  if (known) return known
  const open = opened(at)
  const made: Held = {
    key,
    open,
    opened: false,
    drawn: new Map(),
    texts: new Map(),
    reads: 0,
    unheld: whenQuiet(() => {
      if (!made.reads && !holders.has(key)) forget(made)
    }, UNHELD_FOR),
  }
  held.set(key, made)
  open.then(
    () => (made.opened = true),
    (error: unknown) => {
      if (!(error instanceof DamagedFile)) forget(made)
    },
  )
  return made
}
async function reading<T>(at: PaperAt, none: T, read: (one: Held) => Promise<T>): Promise<T> {
  const one = heldOf(at)
  if (!one) return none
  one.reads += 1
  try {
    return await read(one)
  } catch (error: unknown) {
    quietly(error)
    return none
  } finally {
    one.reads -= 1
    if (!one.reads) one.unheld()
  }
}
const readingPage = <T>(
  at: PaperAt,
  number: number,
  none: T,
  read: (page: PDFPageProxy, one: Held, doc: PDFDocumentProxy) => Promise<T> | T,
): Promise<T> =>
  reading(at, none, async (one) => {
    const { doc } = (await one.open).pdf
    return number < 1 || number > doc.numPages ? none : read(await doc.getPage(number), one, doc)
  })
const nowhere = (at: PaperAt): Error => new Error(`${at.file} is nowhere this space can read`)
async function opened(at: PaperAt): Promise<Opened> {
  let refused = nowhere(at)
  for (const path of paperPlaces(at)) {
    const pdf = await openDocument(forReader(path)).catch((error: unknown) => {
      if (unreadable(error)) refused = new DamagedFile(at.file)
      quietly(error)
      return null
    })
    if (pdf) return { pdf, path, bytes: () => fileBytes(path) }
  }
  const fetched = await fromAccount(at).catch(quietly)
  if (!fetched) throw refused
  const copy = fetched.slice()
  return { pdf: await openBytes(fetched), path: null, bytes: () => Promise.resolve(copy) }
}
export async function paperBytesOf(at: PaperAt, reach: Reach): Promise<Uint8Array | null> {
  if (!(await paperInReach(at, reach))) return null
  for (const path of paperPlaces(at)) {
    const bytes = await fileBytes(path).catch(quietly)
    if (bytes) return bytes
  }
  const fetched = await fromAccount(at)
  if (!fetched) throw nowhere(at)
  return fetched
}
async function fromAccount(at: PaperAt): Promise<Uint8Array | null> {
  if (at.card) return null
  const idOf = async (note: string) => (await import('../../sync-store/src/api')).sync.tracked(note)?.id
  const note = pathOf(at.note)
  const id = typeof at.note === 'object' ? at.note.shared : note && isPagesTarget(note) ? await idOf(note) : null
  if (!id) return null
  const { paperFromAccount } = await import('../../sync-client/src/api')
  return await paperFromAccount(id, note)
}
export function paperOf(
  at: PaperAt,
  number: number,
  signal?: AbortSignal,
  aside = false,
  density = SCALE,
): Promise<Paper | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return reading(at, null, (one) => {
    const key = `${number}@${density}#${repaints.now}`
    const drawing = one.drawn.get(key) ?? asked(one, key, number, density)
    drawing.aside &&= aside
    if (drawing.pixels) keep(drawing)
    wants(drawing, signal)
    return drawing.paper
  })
}
function asked(one: Held, key: string, number: number, density: number): Drawing {
  let settle: Drawing['settle'] = () => undefined
  const paper = new Promise<Paper | null>((done) => (settle = done))
  const stop = new AbortController()
  const made: Drawing = { one, key, number, density, aside: true, wanted: 0, pixels: 0, stop, paper, settle }
  one.drawn.set(key, made)
  void one.open.then(
    () => {
      if (stop.signal.aborted) return
      queue.push(made)
      unawaited(pump())
    },
    (error: unknown) => {
      quietly(error)
      drop(made)
    },
  )
  return made
}
function wants(drawing: Drawing, signal: AbortSignal | undefined) {
  drawing.wanted += signal ? 1 : Infinity
  signal?.addEventListener(
    'abort',
    () => {
      drawing.wanted -= 1
      if (!drawing.wanted && !drawing.pixels) drop(drawing)
    },
    { once: true },
  )
}
function drop(drawing: Drawing) {
  if (drawing.one.drawn.get(drawing.key) === drawing) drawing.one.drawn.delete(drawing.key)
  if (queue.includes(drawing)) queue.splice(queue.indexOf(drawing), 1)
  drawing.stop.abort()
  if (drawing.pixels) void drawing.paper.then((paper) => paper?.image.close())
  else drawing.settle(null)
}
function keep(drawing: Drawing) {
  const { drawn } = drawing.one
  drawn.delete(drawing.key)
  drawn.set(drawing.key, drawing)
  const done = [...drawn.values()].filter((one) => one.pixels)
  let pixels = done.reduce((sum, one) => sum + one.pixels, 0)
  for (const [index, oldest] of done.slice(0, -1).entries()) {
    if (done.length - index <= KEPT && pixels <= KEPT_PIXELS) return
    pixels -= oldest.pixels
    drop(oldest)
  }
}
function next(): Drawing | undefined {
  const at = queue.findIndex((one) => !one.aside)
  return queue.splice(at < 0 ? 0 : at, 1)[0]
}
async function pump() {
  if (pumping) return
  pumping = true
  for (let drawing = next(); drawing; drawing = next()) {
    const paper = await draw(drawing).catch(quietly)
    if (drawing.stop.signal.aborted || !paper) {
      paper?.image.close()
      drop(drawing)
      continue
    }
    drawing.pixels = paper.image.width * paper.image.height
    keep(drawing)
    drawing.settle(paper)
  }
  pumping = false
}
async function draw({ one, number, density, stop }: Drawing): Promise<Paper | null> {
  const { doc } = (await one.open).pdf
  if (number < 1 || number > doc.numPages) return null
  const page = await doc.getPage(number)
  const wanted = page.getViewport({ scale: PDF_TO_CSS })
  const scale = PDF_TO_CSS * drawScale(wanted.width, wanted.height, density)
  const view = page.getViewport({ scale })
  const [width, height] = [view.width, view.height].map((side) => Math.max(1, Math.round(side))) as [number, number]
  const image = await rendered(one, page, { number, scale, offsetX: 0, offsetY: 0, width, height }, stop.signal)
  return image && { image, width: Math.round(wanted.width), height: Math.round(wanted.height) }
}
export function paperAhead(at: PaperAt): void {
  void reading(at, null, (one) => one.open)
}
export const outlineOf = (at: PaperAt): Promise<PdfHeading[]> =>
  reading(at, [], async (one) => readOutline((await one.open).pdf.doc))
export const paperPathOf = (at: PaperAt): Promise<string | null> =>
  reading(at, null, async (one) => (await one.open).path)
export interface PaperView {
  transform: Transform
  width: number
  height: number
}
function viewIn(page: PDFPageProxy): PaperView {
  const view = page.getViewport({ scale: 1 })
  return { transform: matrixOf(view.transform), width: view.width, height: view.height }
}
export const viewOf = (at: PaperAt, number: number): Promise<PaperView | null> => readingPage(at, number, null, viewIn)
export const linksOf = (at: PaperAt, number: number): Promise<PaperLink[]> =>
  readingPage(at, number, [], async (page, _one, doc) => {
    const view = viewIn(page)
    const found = await Promise.all(
      pointingIn(await page.getAnnotations({ intent: 'display' })).map(async (one) => {
        const box = placed(one, view)
        if (!box) return []
        const paper = one.url ? null : await paperOfDest(doc, one.dest)
        return box.url || paper ? [{ ...box, paper }] : []
      }),
    )
    return found.flat()
  })
export const paperIsLocked = (at: PaperAt): Promise<boolean> =>
  reading(at, false, async (one) => {
    const { doc } = (await one.open).pdf
    const allowed = await doc.getPermissions().catch(quietly)
    return allowed !== null
  })
function awayOf(one: Held): Promise<number | null> {
  one.away ??= one.open
    .then(async ({ bytes }) => {
      const data = await bytes()
      return held.get(one.key) === one ? ((await paperAway())?.openAway(data) ?? null) : null
    })
    .catch((error: unknown) => {
      quietly(error)
      return null
    })
  return one.away
}
async function rendered(
  one: Held,
  page: PDFPageProxy,
  asked: AwayDraw,
  signal: AbortSignal,
): Promise<ImageBitmap | null> {
  const away = await paperAway()
  const doc = away && (await awayOf(one))
  if (away && doc !== null) {
    const drawn = await away.drawAway(doc, asked, signal)
    if (drawn || signal.aborted) {
      page.cleanup()
      return drawn
    }
    away.closeAway(doc)
    one.away = Promise.resolve(null)
    mark('paper drawn here')
  }
  return await drawnHere(page, asked, signal)
}
async function drawnHere(page: PDFPageProxy, asked: AwayDraw, signal: AbortSignal): Promise<ImageBitmap | null> {
  const sheet = sheetOf(asked.width, asked.height)
  const ctx = sheet?.getContext('2d') ?? null
  if (!sheet || !ctx || signal.aborted) {
    page.cleanup()
    return null
  }
  const { scale, offsetX, offsetY } = asked
  const task = page.render({
    canvas: sheet as HTMLCanvasElement,
    canvasContext: ctx as CanvasRenderingContext2D,
    viewport: page.getViewport({ scale, offsetX, offsetY }),
  })
  const stop = () => task.cancel()
  signal.addEventListener('abort', stop, { once: true })
  try {
    await task.promise
  } finally {
    signal.removeEventListener('abort', stop)
    page.cleanup()
  }
  return 'transferToImageBitmap' in sheet ? sheet.transferToImageBitmap() : await createImageBitmap(sheet)
}
export interface Part {
  x: number
  y: number
  width: number
  height: number
}
export const closeUpOf = (
  at: PaperAt,
  number: number,
  part: Part,
  across: number,
  signal: AbortSignal,
): Promise<ImageBitmap | null> =>
  readingPage(at, number, null, async (page, one) => {
    const whole = page.getViewport({ scale: 1 })
    const wide = part.width * whole.width
    const tall = part.height * whole.height
    const most = Math.sqrt(CLOSE_PIXELS / Math.max(1, wide * tall))
    const scale = sharpness(wide, tall, Math.min(across / whole.width, most))
    const asked = {
      number,
      scale,
      offsetX: -part.x * whole.width * scale,
      offsetY: -part.y * whole.height * scale,
      width: Math.max(1, Math.floor(wide * scale)),
      height: Math.max(1, Math.floor(tall * scale)),
    }
    const image = await rendered(one, page, asked, signal)
    if (!signal.aborted) return image
    image?.close()
    return null
  })
const READ_AT_ONCE = 4
export const textsFrom = (
  at: PaperAt,
  first: number,
  signal: AbortSignal,
  take: (number: number, folded: string) => void,
): Promise<void> =>
  reading(at, undefined, async (one) => {
    const { doc } = (await one.open).pdf
    const turns = Array.from(
      { length: doc.numPages },
      (_unused, turn) => ((first - 1 + turn) % doc.numPages) + 1,
    ).values()
    const readOn = async () => {
      for (const number of turns) {
        const folded = await foldedPage(one, doc, number)
        if (signal.aborted) return
        take(number, folded)
      }
    }
    await Promise.all(Array.from({ length: READ_AT_ONCE }, readOn))
  })
function foldedPage(one: Held, doc: PDFDocumentProxy, number: number): Promise<string> {
  const known = one.texts.get(number)
  if (known) return known
  const read = textOfPage(doc, number).then(foldedOf, (error: unknown) => {
    quietly(error)
    return ''
  })
  one.texts.set(number, read)
  return read
}
export interface Words {
  runs: string[]
  divs: HTMLElement[]
}
export const wordsInto = (
  at: PaperAt,
  number: number,
  width: number,
  into: HTMLElement,
  signal: AbortSignal,
): Promise<Words | null> =>
  readingPage(at, number, null, async (page) => {
    const content = await page.getTextContent()
    if (signal.aborted) return null
    const items = byWord(content.items)
    const view = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
    return {
      runs: runsOfItems(items),
      divs: layLines({ ...content, items }, matrixOf(view.transform), view.scale, into),
    }
  })
export function holdPaper(at: PaperAt): () => void {
  const key = keyOf(at)
  const hold = Symbol(key)
  const all = holders.get(key) ?? new Set()
  holders.set(key, all.add(hold))
  return () => {
    if (!all.delete(hold) || all.size) return
    holders.delete(key)
    forget(held.get(key))
  }
}
export class PapersHeld {
  release: () => void = () => undefined
  keep(papers: readonly PaperAt[]): void {
    const before = this.release
    const taken = papers.map(holdPaper)
    this.release = () => {
      for (const release of taken) release()
    }
    before()
  }
}
const editions = new SvelteMap<string, number>()
export function paperEdition(at: PaperAt): number {
  let edition = repaints.now
  for (const place of paperPlaces(at)) {
    edition += editions.get(pathKey(place)) ?? 0
  }
  return edition
}
function readAnew(path: string): void {
  const wanted = pathKey(path)
  lentRewritten(path)
  for (const one of [...held.values()]) {
    if (one.key.split('\n').some((place) => pathKey(place) === wanted)) forget(one)
  }
  editions.set(wanted, (editions.get(wanted) ?? 0) + 1)
  void import('./extract').then((index) => index.papersChanged())
}
const rewritten = inEveryWindow('paper-written', readAnew)
export const papersCaughtUp = inEveryWindow('papers-caught-up', (root) => {
  const unread = [...held.values()].filter((one) => !one.opened).flatMap((one) => one.key.split('\n'))
  for (const place of new Set(unread)) if (withinSpace(root, place) !== null) readAnew(place)
})
export function paperRewritten(path: string): void {
  if (isPdfTarget(path)) rewritten(path)
}
function forget(one: Held | undefined) {
  if (!one || held.get(one.key) !== one) return
  held.delete(one.key)
  one.unheld.cancel()
  for (const drawing of [...one.drawn.values()]) drop(drawing)
  void one.away?.then(async (doc) => {
    if (doc !== null) (await paperAway())?.closeAway(doc)
  })
  void one.open.then(({ pdf }) => pdf.close()).catch(quietly)
}
