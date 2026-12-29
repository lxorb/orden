import { shownPath } from '@orden/markdown/shown'
import { isPdfTarget } from '@orden/markdown/links'
import type { Reached } from '../../platform/src/api'
import {
  byWord,
  COLOURS,
  frozen,
  type Held,
  type Highlight,
  marksWritten,
  editHighlights,
  loadHighlights,
  openBytes,
  openDocument,
  paperText,
} from '../../pdf/src/api'
import { canWriteAt } from '../../sharing/src/api'
import {
  byPath,
  type Call,
  done,
  maybe,
  namedTab,
  need,
  needScope,
  onDisk,
  oneOf,
  permitted,
  placeOf,
} from '../../agent-verbs/src/api'
import { judged, type Place, readable, Refused } from '../../reader-verbs/src/api'
import { pagesAsked, quadsOver, quoteIn, type Run, runsOf } from './pdf-text'

const MOST_CHARACTERS = 200_000
async function pdfOf(call: Call): Promise<{ place: Place; relative: string; path: Reached }> {
  if (maybe(call, 'tab') !== null) {
    const { place, relative } = namedTab(call, ['pdf'], 'a PDF')
    if (relative === null) throw new Refused('by_hand', 'that PDF is outside every space')
    return pdfOf(byPath(call, place, relative))
  }
  const place = placeOf(call)
  const relative = judged(place, need(call, 'path'))
  if (!isPdfTarget(relative)) throw new Refused('bad_arguments', `${relative} is not a PDF`)
  return { place, relative, path: await readable(call, onDisk(place, relative), relative) }
}
const unread = (): never => {
  throw new Refused('failed', 'that PDF could not be read')
}
const opened = (path: Reached) => openDocument(path).catch(unread)
type Paper = Awaited<ReturnType<typeof openBytes>>['doc']
async function runsOn(doc: Paper, number: number): Promise<Run[]> {
  const page = await doc.getPage(number)
  const runs = runsOf(byWord((await page.getTextContent()).items))
  page.cleanup()
  return runs
}
async function wordsOn(doc: Paper, asked: string | null, kept: ReadonlyMap<number, string>) {
  const pages: { page: number; text: string }[] = []
  let characters = 0
  for (const page of pagesAsked(asked, doc.numPages)) {
    const text = kept.get(page) ?? (await runsOn(doc, page)).map((run) => run.str).join('')
    if (characters + text.length > MOST_CHARACTERS) return { pages, truncated: true }
    characters += text.length
    pages.push({ page, text })
  }
  return { pages, truncated: false }
}
export async function readPdf(call: Call) {
  const { relative, path } = await pdfOf(call)
  const held = await opened(path)
  try {
    const kept = new Map((await paperText(path, held.hash))?.pages ?? [])
    const { pages, truncated } = await wordsOn(held.doc, maybe(call, 'pages'), kept)
    return done({ path: relative, count: held.doc.numPages, pages, ...(truncated ? { truncated } : {}) }, relative)
  } finally {
    await held.close()
  }
}
export async function paperShown(bytes: Uint8Array): Promise<{ text: string; truncated: boolean }> {
  const held = await openBytes(bytes).catch(unread)
  try {
    const { pages, truncated } = await wordsOn(held.doc, null, new Map())
    return { text: pages.map(({ page, text }) => `Page ${String(page)}\n${text}`).join('\n\n'), truncated }
  } finally {
    await held.close()
  }
}
const HELD: Record<Held, string> = {
  newer: 'the highlights beside that PDF were written by a newer Orden, so they were left as they are',
  unreadable: 'the highlights beside that PDF could not be read, so they were left as they are',
  damaged: 'the highlights file beside that PDF is damaged, so it was left as it is',
}
export async function pdfHighlights(call: Call) {
  const { relative, path } = await pdfOf(call)
  const sheet = await loadHighlights(path)
  switch (oneOf('op', need(call, 'op'), ['list', 'add'])) {
    case 'list': {
      const held = frozen(sheet)
      if (held && held !== 'newer') throw new Refused('failed', HELD[held])
      return done(
        sheet.highlights.map(({ id, page, text, colour, created }) => ({
          id,
          page,
          text,
          colour,
          created: new Date(created).toISOString(),
        })),
        relative,
      )
    }
    case 'add': {
      needScope(call, 'notes.write', 'a highlight')
      if (!canWriteAt(path)) throw new Refused('read_only', 'that PDF is shared with you to read')
      const mark = await markOf(call, path)
      await permitted(call, null, `Highlight "${mark.text.slice(0, 80)}" in ${shownPath(relative)}`)
      const written = await editHighlights(path, (now) => ({
        ...now,
        highlights: [...now.highlights, mark],
      }))
      if (typeof written === 'string') throw new Refused('failed', HELD[written])
      marksWritten(path)
      return done({ id: mark.id, page: mark.page, text: mark.text })
    }
  }
}
function colourOf(said: unknown): number {
  const named = ['accent', 'green', 'yellow'].indexOf(String(said).trim().toLowerCase())
  if (named !== -1) return named
  const at = Math.floor(Number(said))
  return Number.isInteger(at) && at >= 0 && at < COLOURS.length ? at : 0
}
async function markOf(call: Call, path: Reached): Promise<Highlight> {
  const quote = need(call, 'quote')
  const asked = Number(call.args.page)
  const colour = colourOf(call.args.colour)
  const held = await opened(path)
  try {
    const pages = Number.isInteger(asked) && asked >= 1 ? [asked] : pagesAsked(null, held.doc.numPages)
    const found: { page: number; runs: Run[]; from: number; to: number }[] = []
    for (const page of pages) {
      if (page > held.doc.numPages) throw new Refused('not_found', `the PDF has ${held.doc.numPages} pages`)
      const runs = await runsOn(held.doc, page)
      for (const place of quoteIn(runs, quote)) found.push({ page, runs, ...place })
    }
    const [only] = found
    if (!only)
      throw new Refused('not_found', `"${quote}" is not in the PDF${pages.length === 1 ? ` on page ${pages[0]}` : ''}`)
    if (found.length > 1) {
      const where = [...new Set(found.map((one) => one.page))].join(', ')
      throw new Refused('bad_arguments', `"${quote}" is there ${found.length} times (pages ${where}): quote more of it`)
    }
    return {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      page: only.page,
      text: quote,
      quads: quadsOver(only.runs, only.from, only.to),
      colour,
      created: Date.now(),
    }
  } finally {
    await held.close()
  }
}
