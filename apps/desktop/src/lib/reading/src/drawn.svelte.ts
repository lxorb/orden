import { portOf, untilLoaded } from '@orden/contracts'
import type { FileDrawing } from '@orden/editor'
import { door } from '@orden/markdown/door'
import { decodeTarget } from '@orden/markdown/links'
import { links } from '../../link-index/src/api'
import { forReader, joinPath, nameOf, readText, samePath } from '../../platform/src/api'

export interface Drawn extends FileDrawing {
  root: string
}
const FIRST_PAGE = 1
const AHEAD = '400px'
const FALLBACK_WIDTH = 640
const MOST_PIXELS = 4 * 1024 * 1024
const DRAWN = 'embed-drawn'
const SHEET = 'embed-sheet'
const pdfPart = door(() => untilLoaded(() => import('../../pdf/src/api')))
const current = new WeakMap<HTMLElement, symbol>()
export function drawFile(card: HTMLElement, file: Drawn): () => void {
  let near = false
  const follow = () =>
    following(file, () => {
      current.delete(card)
      look()
    })
  let unfollow = current.has(card) ? follow() : null
  function look() {
    if (!near || current.has(card)) return
    unfollow ??= follow()
    const mine = Symbol(file.path)
    current.set(card, mine)
    const latest = () => current.get(card) === mine
    void fill(card, file, () => latest() && card.isConnected).then((landed) => {
      if (!landed && latest()) current.delete(card)
    })
  }
  const seen = new IntersectionObserver(
    (entries) => {
      near = entries.at(-1)?.isIntersecting ?? near
      look()
    },
    { rootMargin: AHEAD },
  )
  seen.observe(card)
  return () => {
    unfollow?.()
    seen.disconnect()
  }
}
function following(file: Drawn, changed: () => void): () => void {
  if (file.kind === 'canvas') {
    const path = joinPath(file.root, file.path)
    return links.hearSaves((saved) => {
      if (samePath(saved, path)) changed()
    })
  }
  let stop: (() => void) | null = null
  let stopped = false
  void pdfPart().then(({ paperEdition }) => {
    if (stopped) return
    const edition = () => paperEdition({ file: file.path, note: null, root: file.root })
    const first = edition()
    stop = $effect.root(() => {
      $effect(() => {
        if (edition() !== first) changed()
      })
    })
  })
  return () => {
    stopped = true
    stop?.()
  }
}
export function inlineFiles(surface: HTMLElement, root: string | null): () => void {
  if (root === null) return () => undefined
  const cards = surface.querySelectorAll<HTMLElement>('.embed-file[data-file]')
  const stops = [...cards].flatMap((card) => {
    const file = askedBy(card, root)
    return file === null ? [] : [drawFile(card, file)]
  })
  return () => {
    for (const stop of stops) stop()
  }
}
function askedBy(card: HTMLElement, root: string): Drawn | null {
  const kind = card.dataset.kind
  if (kind !== 'pdf' && kind !== 'canvas') return null
  const href = card.querySelector('a[href]')?.getAttribute('href')
  const path = decodeTarget(href?.split('#', 1)[0] ?? '')
  if (!path) return null
  const page = Number(card.dataset.page)
  return { kind, path, root, page: Number.isInteger(page) && page >= 1 ? page : null }
}
async function fill(card: HTMLElement, file: Drawn, showing: () => boolean): Promise<boolean> {
  const width = Math.round(card.clientWidth) || FALLBACK_WIDTH
  const drawing = await (file.kind === 'pdf' ? paperPage(file, width) : plane(file)).catch(() => null)
  if (drawing === null || !showing()) return false
  const sheet = card.querySelector(`.${SHEET}`) ?? into(card)
  sheet.replaceChildren(drawing)
  card.classList.add(DRAWN)
  return true
}
function into(card: HTMLElement): HTMLElement {
  const named = card.querySelector('a[href]')
  if (!(named instanceof HTMLAnchorElement)) {
    const holder = document.createElement('span')
    holder.className = SHEET
    holder.setAttribute('aria-hidden', 'true')
    card.prepend(holder)
    return holder
  }
  const link = document.createElement('a')
  link.className = `${named.className} ${SHEET}`.trim()
  link.setAttribute('href', named.getAttribute('href') ?? '')
  link.tabIndex = -1
  link.setAttribute('aria-hidden', 'true')
  card.prepend(link)
  return link
}
async function paperPage(file: Drawn, width: number): Promise<HTMLCanvasElement | null> {
  const { openDocument, sheetFor } = await import('../../pdf/src/api')
  const held = await openDocument(forReader(joinPath(file.root, file.path)))
  try {
    const number = file.page ?? FIRST_PAGE
    if (number > held.doc.numPages) return null
    const page = await held.doc.getPage(number)
    try {
      const at = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
      const sheet = document.createElement('canvas')
      const fit = sheetFor(at, MOST_PIXELS, window.devicePixelRatio || 1)
      sheet.width = fit.width
      sheet.height = fit.height
      const context = sheet.getContext('2d')
      if (!context) return null
      await page.render({ canvas: sheet, canvasContext: context, viewport: at, ...fit.drawn }).promise
      sheet.addEventListener('contextrestored', () => void redraw(sheet, file, width), { once: true })
      return sheet
    } finally {
      page.cleanup()
    }
  } finally {
    await held.close()
  }
}
async function redraw(lost: HTMLCanvasElement, file: Drawn, width: number): Promise<void> {
  const drawn = await paperPage(file, width).catch(() => null)
  if (drawn) lost.replaceWith(drawn)
}
async function plane(file: Drawn): Promise<Element | null> {
  const port = portOf('canvas.pictures')
  if (!port.ok) return null
  const note = joinPath(file.root, file.path)
  const text = await readText(note)
  if (text === null) return null
  const svg = await port.value.svg({
    text,
    name: nameOf(file.path),
    path: file.path,
    root: file.root,
    note,
  })
  if (svg === null) return null
  const holder = document.createElement('div')
  holder.innerHTML = svg
  return holder.firstElementChild
}
