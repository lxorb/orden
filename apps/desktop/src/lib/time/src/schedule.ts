import { isOwn } from './counted'
import { daysAfter, during, MINUTE, type Piece, piecesIn } from './days'
import type { Minute } from './minutes'
import type { Span } from './records'

export type SpanFields = Partial<Omit<Span, 'id'>>
export type Write =
  { kind: 'add'; span: Span } | { kind: 'change'; id: string; change: SpanFields } | { kind: 'remove'; id: string }
const LEAST_USED = 5 * MINUTE
const JOINED = 2 * MINUTE
const untilOf = (span: Span, now: number): number => span.end ?? Math.max(now, span.start)
const blockOf = (start: number, end: number, activity: string | null, id: string = crypto.randomUUID()): Span => ({
  id,
  start,
  end,
  activity,
  tags: [],
  note: '',
  source: 'manual',
  place: null,
  label: null,
  device: null,
})
function cleared(spans: readonly Span[], start: number, end: number, now: number, except: string | null): Write[] {
  const out: Write[] = []
  for (const span of spans) {
    if (!isOwn(span) || span.id === except) continue
    const until = untilOf(span, now)
    if (until <= start || span.start >= end) continue
    const left = span.start < start
    const right = until > end
    if (left && right) {
      out.push({ kind: 'add', span: { ...span, id: crypto.randomUUID(), end: start } })
      out.push({ kind: 'change', id: span.id, change: { start: end } })
    } else if (left) {
      out.push({ kind: 'change', id: span.id, change: { end: start } })
    } else if (right) {
      out.push({ kind: 'change', id: span.id, change: { start: end } })
    } else {
      out.push({ kind: 'remove', id: span.id })
    }
  }
  return out
}
export function takesTime(spans: readonly Span[], writes: readonly Write[], now: number): boolean {
  return writes.some((one) => {
    if (one.kind === 'add') return false
    const was = ownOf(spans, one.id)
    if (!was || one.kind === 'remove') return was !== null
    const next = { ...was, ...one.change }
    return untilOf(next, now) - next.start < untilOf(was, now) - was.start
  })
}
export function splitBlock(spans: readonly Span[], id: string, at: number, now: number): Write[] {
  const span = ownOf(spans, id)
  if (!span || !(at > span.start && at < untilOf(span, now))) return []
  return [
    { kind: 'add', span: { ...span, id: crypto.randomUUID(), end: at } },
    { kind: 'change', id, change: { start: at } },
  ]
}
export function mergeBlocks(spans: readonly Span[], id: string, other: string, now: number): Write[] {
  const span = ownOf(spans, id)
  const next = ownOf(spans, other)
  if (!span || !next || span.id === next.id) return []
  const start = Math.min(span.start, next.start)
  const running = span.end === null || next.end === null
  const end = Math.max(untilOf(span, now), untilOf(next, now))
  return [...cleared(spans, start, end, now, id), { kind: 'change', id, change: { start, end: running ? null : end } }]
}
export function placeBlock(
  spans: readonly Span[],
  start: number,
  end: number,
  activity: string | null,
  now: number,
  id?: string,
): Write[] {
  if (!(end > start)) return []
  return [...cleared(spans, start, end, now, null), { kind: 'add', span: blockOf(start, end, activity, id) }]
}
const ownOf = (spans: readonly Span[], id: string): Span | null =>
  spans.find((one) => one.id === id && isOwn(one)) ?? null
export function moveBlock(spans: readonly Span[], id: string, start: number, now: number): Write[] {
  const span = ownOf(spans, id)
  const was = span?.end ?? null
  if (span === null || was === null) return []
  const end = start + was - span.start
  return [...cleared(spans, start, end, now, id), { kind: 'change', id, change: { start, end } }]
}
export function resizeBlock(spans: readonly Span[], id: string, start: number, end: number, now: number): Write[] {
  const span = ownOf(spans, id)
  if (!span) return []
  const until = span.end === null ? Math.max(now, span.start) : end
  if (!(until > start)) return []
  const change = span.end === null ? { start } : { start, end }
  return [...cleared(spans, start, until, now, id), { kind: 'change', id, change }]
}
export function setActivity(spans: readonly Span[], id: string, activity: string | null): Write[] {
  return ownOf(spans, id) ? [{ kind: 'change', id, change: { activity } }] : []
}
export function removeBlock(spans: readonly Span[], id: string): Write[] {
  return ownOf(spans, id) ? [{ kind: 'remove', id }] : []
}
interface Stretch {
  from: number
  to: number
}
export function notSet(
  spans: readonly Span[],
  minutes: readonly Minute[],
  from: number,
  to: number,
  now: number,
): Stretch[] {
  const out: Stretch[] = []
  const between = (before: number | null, after: number | null) => {
    const runs: Stretch[] = []
    for (const { at, active, locked } of during(minutes, before ?? from, after ?? to)) {
      if (active <= 0 || locked === true) continue
      const run = runs.at(-1)
      if (run && at - run.to <= JOINED) run.to = at + MINUTE
      else runs.push({ from: at, to: at + MINUTE })
    }
    const used = runs.filter((one) => one.to - one.from >= LEAST_USED)
    const [first, last] = [used[0], used.at(-1)]
    if (first && last) out.push({ from: before ?? first.from, to: Math.min(now, after ?? (now < to ? now : last.to)) })
  }
  let reach: number | null = null
  for (const piece of piecesIn(spans, from, to, now, isOwn)) {
    if (reach === null || piece.from > reach) between(reach, piece.from)
    reach = Math.max(reach ?? piece.to, piece.to)
  }
  between(reach, null)
  return out
}
export interface Slice {
  activity: string | null
  ms: number
}
export interface RangeTotals {
  slices: Slice[]
  ms: number
  untracked: number
}
function notSetIn(spans: readonly Span[], minutes: readonly Minute[], from: number, to: number, now: number): number {
  let ms = 0
  for (let day = from; day < to && day <= now; day = daysAfter(day, 1)) {
    for (const gap of notSet(spans, minutes, day, Math.min(daysAfter(day, 1), to), now)) ms += gap.to - gap.from
  }
  return ms
}
export function rangeTotals(
  spans: readonly Span[],
  minutes: readonly Minute[],
  from: number,
  to: number,
  now: number,
  { untracked }: { untracked: boolean },
): RangeTotals {
  const held = slicesIn(spans, from, to, now)
  const named = held.filter((one) => one.activity !== null)
  const unnamed = held.find((one) => one.activity === null)?.ms ?? 0
  const loose = untracked ? unnamed + notSetIn(spans, minutes, from, to, now) : 0
  const slices = loose > 0 ? [...named, { activity: null, ms: loose }] : named
  return { slices, ms: slices.reduce((sum, one) => sum + one.ms, 0), untracked: loose }
}
const later = (top: Span | null, one: Span): Span =>
  !top || one.start > top.start || (one.start === top.start && one.id > top.id) ? one : top
function slicesIn(spans: readonly Span[], start: number, end: number, now: number): Slice[] {
  const pieces = piecesIn(spans, start, end, now, isOwn).filter((one) => one.to > one.from)
  const edges = [...new Set(pieces.flatMap((one) => [one.from, one.to]))].sort((one, other) => one - other)
  const by = new Map<string | null, number>()
  let begun = 0
  let open: Piece[] = []
  for (const [index, from] of edges.entries()) {
    const to = edges[index + 1] ?? from
    for (let one = pieces[begun]; one && one.from <= from; one = pieces[begun]) {
      open.push(one)
      begun += 1
    }
    open = open.filter((one) => one.to > from)
    const top = open.map((one) => one.span).reduce<Span | null>(later, null)
    if (!top) continue
    by.set(top.activity, (by.get(top.activity) ?? 0) + to - from)
  }
  return [...by]
    .map(([activity, held]) => ({ activity, ms: held }))
    .sort(
      (one, other) =>
        other.ms - one.ms ||
        Number(one.activity === null) - Number(other.activity === null) ||
        (one.activity ?? '').localeCompare(other.activity ?? ''),
    )
}
