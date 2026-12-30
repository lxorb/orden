import { readProperties } from '@orden/markdown/properties'
import { metMatter } from '@orden/markdown/matter-met'
import { fenceMark } from '@orden/markdown/fences'
import { rowsOf } from '@orden/markdown/links'
import { type Block, blocksOf, contentOf } from './blocks'
import { edits, lettersIn, remembering, wordEdits } from '@orden/rooms/diff'
import { tokens } from '@orden/rooms/words'
import { analyse, type Analysis, type Edit, type Meeting, type Span } from './merge3'
import { often, tally } from './both-stand'
import { mergedOn } from './merged-on'

export const CONTESTED = 80
const REWRITTEN = 16
export type Verdict = 'clean' | 'minor' | 'diverged'
type Broken = 'front-matter' | 'fence'
export interface Times {
  local: number
  remote: number
}
export interface Overlap {
  base: Span
  local: Span
  remote: Span
  size: number
  asks: 'size' | 'block' | null
}
export interface Divergence {
  verdict: Verdict
  overlaps: readonly Overlap[]
  resolution: string | null
  broken: Broken | null
}
export interface Excerpt {
  text: string
  marks: [number, number][]
}
function startIn(at: number, sideEdits: readonly Edit[]): number {
  let shift = 0
  for (const edit of sideEdits) {
    if (edit.from >= at) break
    if (edit.to > at) return edit.from + shift
    shift += edit.insert.length - (edit.to - edit.from)
  }
  return at + shift
}
function endIn(at: number, sideEdits: readonly Edit[]): number {
  let shift = 0
  for (const edit of sideEdits) {
    if (edit.from >= at) break
    if (edit.to > at) return edit.from + shift + edit.insert.length
    shift += edit.insert.length - (edit.to - edit.from)
  }
  return at + shift
}
function spanIn(base: Span, sideEdits: readonly Edit[]): Span {
  return { from: startIn(base.from, sideEdits), to: endIn(base.to, sideEdits) }
}
function intersects(edit: Edit, span: Span): boolean {
  if (edit.from === edit.to) return span.from <= edit.from && edit.from <= span.to
  return edit.from < span.to && edit.to > span.from
}
function writtenIn(block: Block, sideEdits: readonly Edit[]): number {
  let sum = 0
  for (const edit of sideEdits) {
    if (!intersects(edit, block)) continue
    sum += edit.insert.length
    sum += Math.max(0, Math.min(edit.to, block.to) - Math.max(edit.from, block.from))
  }
  return sum
}
function deletedBy(words: Block, sideEdits: readonly Edit[]): Edit | null {
  return sideEdits.find((edit) => edit.from <= words.from && edit.to >= words.to && !edit.insert.trim()) ?? null
}
function rewrittenBlocks(base: string, analysis: Analysis): Span[] {
  const out: Span[] = []
  for (const block of blocksOf(base)) {
    for (const [gone, kept] of [
      [analysis.local, analysis.own.remote],
      [analysis.remote, analysis.own.local],
    ] as const) {
      const deletion = deletedBy(contentOf(base, block), gone)
      if (!deletion) continue
      const writing = kept.filter((edit) => intersects(edit, block))
      if (writtenIn(block, writing) <= REWRITTEN) continue
      const all = [deletion, ...writing]
      out.push({
        from: all.map((edit) => edit.from).reduce((low, one) => Math.min(low, one), block.from),
        to: all.map((edit) => edit.to).reduce((high, one) => Math.max(high, one), block.to),
      })
    }
  }
  return out
}
function sizeOver(span: Span, sideEdits: readonly Edit[]): number {
  const inside = (edit: Edit) => intersects(edit, span)
  const written = sideEdits.filter(inside).reduce((sum, edit) => sum + edit.insert.length, 0)
  return written + (span.to - span.from)
}
function frontMatterParses(text: string): boolean {
  return readProperties(text) !== null
}
const fenceOpen = (text: string): boolean =>
  rowsOf(text).some((row) => row.code === null && fenceMark(row.text) !== null)
function brokenBy(local: string, remote: string, merge: string): Broken | null {
  if (frontMatterParses(local) && frontMatterParses(remote) && !frontMatterParses(merge)) return 'front-matter'
  return fenceOpen(merge) && !fenceOpen(local) && !fenceOpen(remote) ? 'fence' : null
}
export function diverge(base: string, local: string, remote: string, times: Times): Divergence {
  const turned = times.local === times.remote ? local < remote : times.local < times.remote
  const [newer, older] = turned ? [remote, local] : [local, remote]
  const matter = metMatter(base, older, newer)
  const { text, ends } = matter ?? { text: '', ends: { base: 0, older: 0, newer: 0 } }
  const under = [base.slice(ends.base), newer.slice(ends.newer), older.slice(ends.older)] as const
  const [was, mine, theirs] = under.map((words) => text + words) as [string, string, string]
  const body = remembering(() => judged(was, mine, theirs))
  const moved = ({ from, to }: Span, end: number): Span => {
    const by = end - text.length
    return { from: Math.max(0, from + by), to: Math.max(0, to + by) }
  }
  const head = (to: number): Span => ({ from: 0, to })
  const over = { base: head(ends.base), local: head(ends.newer), remote: head(ends.older) }
  const overlaps: Overlap[] = body.overlaps.map((one) => ({
    ...one,
    base: moved(one.base, ends.base),
    local: moved(one.local, ends.newer),
    remote: moved(one.remote, ends.older),
  }))
  if (matter?.taken) overlaps.unshift({ ...over, size: text.length, asks: null })
  return {
    ...body,
    verdict: matter && body.verdict === 'clean' ? 'minor' : body.verdict,
    overlaps: turned ? overlaps.map((one) => ({ ...one, local: one.remote, remote: one.local })) : overlaps,
  }
}
export function bothRewrote(base: string, one: string, other: string): boolean {
  const keeps = (text: string) => {
    let at = 0
    return base.split('\n').every((line) => {
      const found = text.indexOf(line, at)
      at = found + line.length
      return found >= 0
    })
  }
  return !keeps(one) && !keeps(other) && diverge(base, one, other, { local: 1, remote: 0 }).verdict === 'diverged'
}
function judged(base: string, newer: string, older: string): Divergence {
  const analysis = analyse(base, newer, older)
  const all = [...analysis.local, ...analysis.remote]
  const overlapAt = (span: Span, size: number, asks: Overlap['asks']): Overlap => ({
    base: span,
    local: spanIn(span, analysis.local),
    remote: spanIn(span, analysis.remote),
    size,
    asks,
  })
  const overlaps = analysis.meetings.map((meeting) =>
    overlapAt(meeting.base, meeting.size, meeting.size > CONTESTED && !oneHoldsTheOther(base, meeting) ? 'size' : null),
  )
  for (const span of rewrittenBlocks(base, analysis)) {
    const met = overlaps.find((overlap) => overlap.base.from < span.to && span.from < overlap.base.to)
    if (met) met.asks ??= 'block'
    else overlaps.push(overlapAt(span, sizeOver(span, all), 'block'))
  }
  overlaps.sort((a, b) => a.base.from - b.base.from)
  let doubts = 0
  const resolution = mergedOn(base, newer, older, () => {
    doubts++
  })
  const broken = brokenBy(newer, older, resolution)
  if (broken !== null || overlaps.some((overlap) => overlap.asks !== null))
    return { verdict: 'diverged', overlaps, resolution: null, broken }
  const whole = !doubts && !overlaps.length && allStands(base, resolution, newer, older)
  return { verdict: whole ? 'clean' : 'minor', overlaps, resolution, broken }
}
const rowsIn = (text: string) => text.split('\n').flatMap((row) => row.trimEnd() || [])
const wordsIn = (text: string) => tokens(text).filter((word) => word.trim())
function counted(units: (text: string) => string[], ...texts: readonly string[]) {
  const [was, now, one, other] = texts.map((text) => tally(units(text)))
  const taken = (unit: string) => Math.max(0, often(was, unit) - Math.min(often(one, unit), often(other, unit)))
  const written = [...(one?.keys() ?? []), ...(other?.keys() ?? [])]
  const short = written.filter((unit) => {
    const most = Math.max(often(one, unit), often(other, unit))
    return most > often(was, unit) && often(now, unit) < most - taken(unit)
  })
  return { short, taken, made: [...(now?.keys() ?? [])].filter((unit) => !one?.has(unit) && !other?.has(unit)) }
}
function allStands(...texts: [base: string, merge: string, one: string, other: string]): boolean {
  const [rows, words] = [counted(rowsIn, ...texts), counted(wordsIn, ...texts)]
  const holding = new Map<string, Set<string>>()
  for (const row of rows.made)
    for (const word of wordsIn(row)) holding.set(word, (holding.get(word) ?? new Set()).add(row))
  const stands = (row: string) => {
    const left = wordsIn(row).filter((word) => lettersIn(word) && !words.taken(word))
    const [first, ...rest] = left.map((word) => holding.get(word)).sort((a, b) => (a?.size ?? 0) - (b?.size ?? 0))
    return [...(first ?? [])].some((made) => rest.every((all) => all?.has(made)))
  }
  return !words.short.length && rows.short.every(stands)
}
function oneHoldsTheOther(base: string, meeting: Meeting): boolean {
  const blank = (list: readonly Edit[]) =>
    list.every((edit) => !edit.insert && !/[\p{L}\p{N}]/u.test(base.slice(edit.from, edit.to)))
  const wrote = (list: readonly Edit[]) => list.some((edit) => edit.insert.trim())
  if ((blank(meeting.local) && wrote(meeting.remote)) || (blank(meeting.remote) && wrote(meeting.local))) return true
  const [mine] = meeting.local
  const [theirs] = meeting.remote
  if (meeting.local.length !== 1 || meeting.remote.length !== 1 || !mine || !theirs) return false
  if (mine.from !== mine.to || theirs.from !== theirs.to) return false
  const here = mine.insert.trim()
  const there = theirs.insert.trim()
  return !!here && !!there && (there.includes(here) || here.includes(there))
}
const MOST_EXCERPT = 480
const CONTEXT = 80
function passage(text: string, span: Span): Span {
  const lineFrom = span.from === 0 ? 0 : text.lastIndexOf('\n', span.from - 1) + 1
  const newline = text.indexOf('\n', Math.max(span.from, span.to - 1))
  const lineTo = newline === -1 ? text.length : newline
  if (lineTo - lineFrom <= MOST_EXCERPT) return { from: lineFrom, to: lineTo }
  let from = Math.max(lineFrom, span.from - CONTEXT)
  let to = Math.min(lineTo, Math.max(span.to, span.from) + CONTEXT, from + MOST_EXCERPT)
  const space = text.indexOf(' ', from)
  if (from > lineFrom && space !== -1 && space < span.from) from = space + 1
  const back = text.lastIndexOf(' ', to)
  if (to < lineTo && back > span.to) to = back
  return { from: Math.min(from, span.from), to: Math.max(to, Math.min(span.to, lineTo)) }
}
function mark(marks: [number, number][], from: number, to: number) {
  if (to > from) marks.push([from, to])
}
export function excerpt(
  base: string,
  local: string,
  remote: string,
  overlaps: readonly Overlap[],
): { local: Excerpt; remote: Excerpt } {
  let first: Overlap | undefined = overlaps.find((one) => one.asks !== null) ?? overlaps[0]
  if (!first) {
    const mine = edits(base, local)
    const theirs = edits(base, remote)
    const edit = [...mine, ...theirs].sort((a, b) => a.from - b.from)[0]
    if (!edit) return { local: { text: '', marks: [] }, remote: { text: '', marks: [] } }
    first = {
      base: edit,
      local: spanIn(edit, mine),
      remote: spanIn(edit, theirs),
      size: 0,
      asks: null,
    }
  }
  const here = passage(local, first.local)
  const there = passage(remote, first.remote)
  const mineText = local.slice(here.from, here.to)
  const theirText = remote.slice(there.from, there.to)
  const localMarks: [number, number][] = []
  const remoteMarks: [number, number][] = []
  let shift = 0
  for (const edit of wordEdits(mineText, theirText)) {
    mark(localMarks, edit.from, edit.to)
    mark(remoteMarks, edit.from + shift, edit.from + shift + edit.insert.length)
    shift += edit.insert.length - (edit.to - edit.from)
  }
  return {
    local: { text: mineText, marks: localMarks },
    remote: { text: theirText, marks: remoteMarks },
  }
}
