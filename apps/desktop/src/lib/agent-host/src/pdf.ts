import { shownPath } from '@orden/markdown/shown'
import { isPdfTarget } from '@orden/markdown/links'
import { type Reached, withinSpace } from '../../platform/src/api'
import {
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
import { crateBytes, ON_DISK } from './pictures'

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
async function runsOn(doc: Awaited<ReturnType<typeof openBytes>>['doc'], number: number): Promise<Run[]> {
  const page = await doc.getPage(number)
  const runs = runsOf((await page.getTextContent()).items)
  page.cleanup()
  return runs
}
async function paperAsked(call: Call) {
  const asked = maybe(call, 'tab') === null ? maybe(call, 'path') : null
  if (asked !== null && ON_DISK.test(asked) && withinSpace(placeOf(call).space.root, asked) === null) {
    needScope(call, 'files', 'a PDF outside the spaces')
    const bytes = await crateBytes(call, { file: asked })
    return { relative: asked, held: await openBytes(bytes).catch(unread), kept: null }
  }
  const { relative, path } = await pdfOf(call)
  const held = await openDocument(path).catch(unread)
  return { relative, held, kept: await paperText(path, held.hash) }
}
export async function readPdf(call: Call) {
  const { relative, held, kept: paper } = await paperAsked(call)
  try {
    const count = held.doc.numPages
    const pages: { page: number; text: string }[] = []
    let characters = 0
    let truncated = false
    const kept = new Map(paper?.pages ?? [])
    for (const page of pagesAsked(maybe(call, 'pages'), count)) {
      const text = kept.get(page) ?? (await runsOn(held.doc, page)).map((run) => run.str).join('')
      if (characters + text.length > MOST_CHARACTERS) {
        truncated = true
        break
      }
      characters += text.length
      pages.push({ page, text })
    }
    return done({ path: relative, count, pages, ...(truncated ? { truncated: true } : {}) }, relative)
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
  const held = await openDocument(path).catch(unread)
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
