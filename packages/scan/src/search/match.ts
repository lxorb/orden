import { frontMatterBlock, frontMatterKeys, frontMatterList } from '@orden/markdown/front-matter'
import { searchBacktracksWildly } from '@orden/markdown/pattern-cost'
import { taskAt } from '@orden/markdown/tasks'
import { CodeBlocks, WORDS } from '@orden/markdown/fences'
import { isHeading } from '@orden/markdown/lead'
import { lineAt, lineStarts } from './lines'
import { composed, inWritten, type Range } from './composed'
import { type Ended, isEmpty, type Query, type Unit } from './query'
import { tagPath, tagsIn } from './tags'

export interface SearchNote {
  path: string
  relative: string
  name: string
  body: string
  folded?: (() => string) | undefined
  starts?: (() => readonly number[]) | undefined
}
export function foldedOnce(body: string): () => string {
  let made: string | null = null
  return () => (made ??= fold(body))
}
export type { Range }
export interface Span extends Range {
  groups?: readonly string[]
}
interface Seen extends SearchNote {
  raw: string
  pictures: readonly Range[]
}
const PICTURE = /data:image\/[A-Za-z0-9_.+;=-]{1,99};base64,/g
const PAST_DATA = /[^A-Za-z0-9+/=]/g
export function blanked(note: SearchNote): Seen {
  const raw = composed(note.body)
  const asWritten = raw === note.body
  const pictures: Range[] = []
  let seen = ''
  let at = 0
  PICTURE.lastIndex = 0
  while (PICTURE.test(raw)) {
    const from = PICTURE.lastIndex
    PAST_DATA.lastIndex = from
    const to = PAST_DATA.exec(raw)?.index ?? raw.length
    seen += raw.slice(at, from) + ' '.repeat(to - from)
    pictures.push({ from, to })
    at = to
    PICTURE.lastIndex = to
  }
  const body = seen + raw.slice(at)
  return {
    path: note.path,
    relative: composed(note.relative),
    name: composed(note.name),
    body,
    raw,
    pictures,
    folded: asWritten && !pictures.length ? note.folded : foldedOnce(body),
    starts: asWritten ? note.starts : undefined,
  }
}
const touches = (span: Range, { pictures }: Seen): boolean =>
  pictures.some(({ from, to }) => span.to > from && span.from < to)
const cuts = (span: Range, { pictures }: Seen): boolean =>
  pictures.some(({ from, to }) => span.to > from && span.from < to && (span.from > from || span.to < to))
export interface Hit {
  path: string
  name: string
  line: number
  page?: number
  tab?: string
  text: string
  ranges: Range[]
  bare?: true
  score?: number
}
const LINE = 200
const asComposed = (query: Query): Query =>
  JSON.parse(JSON.stringify(query), (_, held: unknown) => (typeof held === 'string' ? composed(held) : held)) as Query
const shownLine = (raw: string): string => Array.from(raw.trim()).slice(0, LINE).join('')
export function lineNow({ text, line }: Pick<Hit, 'text' | 'line'>, body: string): number {
  const same = body.split('\n').flatMap((raw, at) => (shownLine(composed(raw)) === text ? [at] : []))
  return same.sort((one, other) => Math.abs(one - line) - Math.abs(other - line))[0] ?? line
}
export const shownWhole = (text: string): boolean => Array.from(text).length < LINE
export interface Work {
  notes: number
  regions: number
  needles: number
  characters: number
}
const nothing = (): Work => ({ notes: 0, regions: 0, needles: 0, characters: 0 })
const work = nothing()
export function workDone(): Work {
  const done = { ...work }
  Object.assign(work, nothing())
  return done
}
export function fold(written: string): string {
  const text = written.includes('Σ') ? written.replaceAll('Σ', 'σ') : written
  const lowered = text.toLowerCase()
  if (lowered.length === text.length) return lowered
  let out = ''
  for (const letter of text) {
    const lower = letter.toLowerCase()
    out += lower.length === letter.length ? lower : letter
  }
  return out
}
const A_TASK: Partial<Record<Unit, 'any' | 'todo' | 'done'>> = {
  task: 'any',
  'task-todo': 'todo',
  'task-done': 'done',
}
function unitsIn(body: string, starts: readonly number[], unit: Unit): Range[] {
  const ends = starts.map((start, index) => {
    const next = starts[index + 1]
    if (next === undefined) return body.length
    return next - 2 >= start && body.charAt(next - 2) === '\r' ? next - 2 : next - 1
  })
  if (unit === 'line') {
    return starts.map((from: number, index: number) => ({ from, to: ends[index] ?? body.length }))
  }
  const state = A_TASK[unit]
  if (state) {
    const found: Range[] = []
    const code = new CodeBlocks()
    for (const [index, start] of starts.entries()) {
      const end = ends[index] ?? body.length
      const text = body.slice(start, end)
      if (code.line(text) !== WORDS) continue
      const task = taskAt(text)
      if (!task) continue
      if (state === 'todo' && task.done) continue
      if (state === 'done' && !task.done) continue
      found.push({ from: start + task.marker, to: end })
    }
    return found
  }
  const out: Range[] = []
  const code = new CodeBlocks()
  let open: number | null = null
  const close = (to: number) => {
    if (open !== null) out.push({ from: open, to })
    open = null
  }
  for (const [index, start] of starts.entries()) {
    const end = ends[index] ?? body.length
    const text = body.slice(start, end)
    if (unit === 'block') {
      if (text.trim() === '') close(ends[index - 1] ?? start)
      else open ??= start
      continue
    }
    if (code.line(text) === WORDS && isHeading(text)) {
      close(ends[index - 1] ?? start)
      open = start
    } else open ??= start
  }
  close(body.length)
  return out
}
const keysIn = (body: string): Set<string> => new Set(frontMatterKeys(body).map((key) => key.toLowerCase()))
interface Facts {
  note: Seen
  folded: string | null
  starts: readonly number[] | null
  tags: string[] | null
  keys: Set<string> | null
  front: Map<string, string[]> | null
  words: number | null
  units: Partial<Record<Unit, Range[]>>
  places: Map<string, number[]>
}
const foldedOf = (facts: Facts): string => (facts.folded ??= facts.note.folded?.() ?? fold(facts.note.body))
const startsOf = (facts: Facts): readonly number[] =>
  (facts.starts ??= facts.note.starts?.() ?? lineStarts(facts.note.body))
const tagsOf = (facts: Facts): string[] => (facts.tags ??= tagsIn(facts.note.body).map((tag) => tagPath(tag.slice(1))))
function propertyOf(facts: Facts, name: string): string[] | undefined {
  if (!(facts.keys ??= keysIn(facts.note.body)).has(name)) return undefined
  const front = (facts.front ??= new Map<string, string[]>())
  const held = front.get(name)
  if (held) return held
  const values = frontMatterList(facts.note.body, name)
  front.set(name, values)
  return values
}
const wordsIn = (body: string): number => frontMatterBlock(body)?.to ?? 0
const wordsFrom = (facts: Facts): number => (facts.words ??= wordsIn(facts.note.body))
const unitsOf = (facts: Facts, unit: Unit): Range[] =>
  (facts.units[unit] ??= unitsIn(facts.note.body, startsOf(facts), unit))
const A_NUMBER = /^-?\d+(?:\.\d+)?$/
const A_DATE = /^(\d{4}-\d{2}-\d{2})(?:[Tt ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/
function wallClock(said: string): string | null {
  const read = A_DATE.exec(said)
  if (!read) return null
  return read[2] ? `${read[1]}T${read[2]}` : (read[1] ?? null)
}
function order(value: string, asked: string): number {
  const one = value.trim()
  const other = asked.trim()
  if (A_NUMBER.test(one) && A_NUMBER.test(other)) {
    const here = Number(one)
    const there = Number(other)
    return here < there ? -1 : here > there ? 1 : 0
  }
  const here = wallClock(one)
  const there = wallClock(other)
  const shared = here && there ? Math.min(here.length, there.length) : 0
  const left = here && there ? here.slice(0, shared) : one.toLowerCase()
  const right = here && there ? there.slice(0, shared) : other.toLowerCase()
  return left < right ? -1 : left > right ? 1 : 0
}
function alike(value: string, asked: string): boolean {
  const one = value.trim()
  const other = asked.trim()
  const measured = (A_NUMBER.test(one) && A_NUMBER.test(other)) || (A_DATE.test(one) && A_DATE.test(other))
  return measured ? order(one, other) === 0 : one.toLowerCase() === other.toLowerCase()
}
const NULLS = new Set(['', '~', 'null', 'Null', 'NULL'])
const heldValue = (value: string): boolean => !NULLS.has(value.trim())
function heldAgainst(value: string, query: Extract<Query, { kind: 'property' }>): boolean {
  const asked = query.value
  if (asked === null) return true
  if (query.compare !== 'has' && query.compare !== 'is' && !heldValue(value)) return false
  switch (query.compare) {
    case 'has':
      return contains(value, asked, true)
    case 'is':
      return alike(value, asked)
    case 'lt':
      return order(value, asked) < 0
    case 'lte':
      return order(value, asked) <= 0
    case 'gt':
      return order(value, asked) > 0
    case 'gte':
      return order(value, asked) >= 0
    case 'range':
      return order(value, asked) >= 0 && order(value, query.upto ?? asked) <= 0
    case 'null':
      return false
  }
}
function pastFrontMatter(body: string, starts: readonly number[]): number {
  const block = frontMatterBlock(body)
  if (!block) return 0
  const past = starts.findIndex((start) => start > block.close)
  return past === -1 ? starts.length : past
}
const contains = (hay: string, needle: string, folded: boolean): boolean =>
  folded ? hay.toLowerCase().includes(needle.toLowerCase()) : hay.includes(needle)
function placesIn(facts: Facts, hay: string, needle: string, folded: boolean): number[] {
  const key = `${folded ? 'i' : ' '}${needle}`
  const held = facts.places.get(key)
  if (held) return held
  work.needles += 1
  work.characters += hay.length
  const found: number[] = []
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
    found.push(at)
  }
  facts.places.set(key, found)
  return found
}
function firstFrom(places: readonly number[], from: number): number {
  let low = 0
  let high = places.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((places[middle] ?? 0) < from) low = middle + 1
    else high = middle
  }
  return low
}
type Found = Span[] | 'no' | 'unsure'
const said = (yes: boolean): Found => (yes ? [] : 'no')
function both(one: Found, other: Found): Found {
  if (one === 'no' || other === 'no') return 'no'
  if (one === 'unsure' || other === 'unsure') return 'unsure'
  for (const span of other) one.push(span)
  return one
}
function either(one: Found, other: Found): Found {
  if (typeof other === 'string') return one === 'no' ? other : one
  if (typeof one === 'string') return other
  for (const span of other) one.push(span)
  return one
}
const foundAt = (spans: Span[], none: Found = 'no'): Found => (spans.length ? spans : none)
function literals(places: readonly number[], length: number, region: Range): Span[] {
  const out: Span[] = []
  const last = region.to - length
  for (let index = firstFrom(places, region.from); index < places.length; index++) {
    const at = places[index]
    if (at === undefined || at > last) break
    out.push({ from: at, to: at + length })
  }
  return out
}
function clip(one: Range, other: Range): Range | null {
  const from = Math.max(one.from, other.from)
  const to = Math.min(one.to, other.to)
  return from <= to ? { from, to } : null
}
export function compiled(source: string, flags: string): RegExp | null {
  try {
    return new RegExp(source, `${flags}u`)
  } catch {
    try {
      return new RegExp(source, flags)
    } catch {
      return null
    }
  }
}
export class Matcher {
  private readonly patterns = new Map<string, RegExp | 'no' | 'unsure'>()
  private readonly wildLines = new Map<string, boolean>()
  private readonly needles = new Map<string, string>()
  private slow = false
  private readonly query: Query
  constructor(asked: Query) {
    this.query = asComposed(asked)
    this.judge(this.query)
  }
  get ended(): Ended {
    return this.slow ? 'slow' : 'whole'
  }
  private judge(query: Query): void {
    if (query.kind === 'regex') this.pattern(query.source, query.fold)
    else if ('of' in query) for (const one of [query.of].flat()) this.judge(one)
  }
  spans(note: SearchNote): Span[] | null {
    const seen = blanked(note)
    return this.found(seen)?.map(inWritten(note.body, seen.raw)) ?? null
  }
  private found(note: Seen): Span[] | null {
    const facts: Facts = {
      note,
      folded: null,
      starts: null,
      tags: null,
      keys: null,
      front: null,
      words: null,
      units: {},
      places: new Map(),
    }
    work.notes += 1
    const found = this.walk(this.query, facts, { from: 0, to: note.body.length })
    return typeof found === 'string' ? null : found
  }
  hits(written: SearchNote, most: number): Hit[] {
    const note = blanked(written)
    const spans = this.found(note)
    if (!spans || most <= 0) return []
    const starts = note.starts?.() ?? lineStarts(note.raw)
    const past = pastFrontMatter(note.raw, starts)
    if (!spans.length) {
      const line = starts.findIndex((start, index) => {
        if (index < past) return false
        return note.raw.slice(start, starts[index + 1] ?? note.raw.length).trim()
      })
      return [this.row(note, starts, Math.max(line, 0), [])]
    }
    const byLine = new Map<number, Range[]>()
    for (const span of [...spans].sort((a, b) => a.from - b.from)) {
      const line = lineAt(starts, span.from)
      const held = byLine.get(line)
      if (held) held.push(span)
      else byLine.set(line, [span])
    }
    return [...byLine.entries()].slice(0, most).map(([line, ranges]) => this.row(note, starts, line, ranges))
  }
  private row(note: Seen, starts: readonly number[], line: number, ranges: Range[]): Hit {
    const from = starts[line] ?? 0
    const next = starts[line + 1]
    const raw = note.raw.slice(from, next === undefined ? note.raw.length : next - 1)
    const lead = raw.length - raw.trimStart().length
    const text = shownLine(raw)
    const moved: Range[] = []
    for (const range of ranges) {
      const start = Math.max(range.from - from - lead, 0)
      const end = Math.min(range.to - from - lead, text.length)
      if (start < end) moved.push({ from: start, to: end })
    }
    const hit: Hit = { path: note.path, name: note.name, line, text, ranges: moved }
    if (!ranges.some((range) => range.from < range.to)) hit.bare = true
    return hit
  }
  private walk(query: Query, facts: Facts, region: Range): Found {
    switch (query.kind) {
      case 'all': {
        let out: Found = []
        for (const one of query.of) {
          out = both(out, this.walk(one, facts, region))
          if (out === 'no') break
        }
        return out
      }
      case 'any':
        return query.of.reduce<Found>((out, one) => either(out, this.walk(one, facts, region)), 'no')
      case 'not': {
        const found = this.walk(query.of, facts, region)
        return found === 'unsure' ? found : said(found === 'no')
      }
      case 'text':
      case 'content': {
        const needle = query.fold ? this.folded(query.text) : query.text
        if (!needle) return 'no'
        const within =
          query.kind === 'content' ? clip({ from: wordsFrom(facts), to: facts.note.body.length }, region) : region
        if (!within) return 'no'
        const hay = query.fold ? foldedOf(facts) : facts.note.body
        const spans = literals(placesIn(facts, hay, needle, query.fold), needle.length, within)
        return foundAt(spans.filter((span) => !touches(span, facts.note)))
      }
      case 'regex':
        return this.matches(query.source, query.fold, facts.note, region)
      case 'path':
        return said(contains(facts.note.relative, query.text, query.fold))
      case 'file':
        return said(contains(facts.note.name, query.text, query.fold))
      case 'tag': {
        const wanted = tagPath(query.tag)
        return said(tagsOf(facts).some((tag) => tag === wanted || tag.startsWith(`${wanted}/`)))
      }
      case 'property': {
        const values = propertyOf(facts, query.name)
        if (query.compare === 'null') return said(!values?.some(heldValue))
        if (values === undefined) return 'no'
        return said(query.value === null || values.some((one) => heldAgainst(one, query)))
      }
      case 'scope': {
        let out: Found = 'no'
        const bare = isEmpty(query.of)
        for (const unit of unitsOf(facts, query.unit)) {
          const within = clip(unit, region)
          if (!within) continue
          work.regions += 1
          out = either(out, bare ? [{ from: within.from, to: within.from }] : this.walk(query.of, facts, within))
        }
        return out
      }
    }
  }
  private folded(text: string): string {
    const held = this.needles.get(text)
    if (held !== undefined) return held
    const made = fold(text)
    this.needles.set(text, made)
    return made
  }
  private pattern(source: string, folded: boolean): RegExp | 'no' | 'unsure' {
    const key = `${folded ? 'i' : ''}\0${source}`
    const held = this.patterns.get(key)
    if (held !== undefined) return held
    const wild = searchBacktracksWildly(source, folded)
    const made = wild ? 'unsure' : (compiled(source, folded ? 'gi' : 'g') ?? 'no')
    this.slow ||= wild
    this.patterns.set(key, made)
    return made
  }
  private matches(source: string, folded: boolean, note: Seen, region: Range): Found {
    const pattern = this.pattern(source, folded)
    if (typeof pattern === 'string') return pattern
    let none: Found = 'no'
    const read = (words: string): Span[] => {
      const pieces = stretches(words, region)
      const fit = pieces.filter(
        ({ from, to, long }) => !long || !this.wildOver(source, folded, to - from, widestRun(words, from, to)),
      )
      if (fit.length === pieces.length) return found(pattern, words.slice(region.from, region.to), region.from)
      this.slow = true
      none = 'unsure'
      return fit.flatMap(({ from, to }) => found(pattern, words.slice(from, to), from))
    }
    let spans = read(note.body)
    if (spans.some((span) => touches(span, note))) spans = read(note.raw).filter((span) => !cuts(span, note))
    return foundAt(spans, none)
  }
  private wildOver(source: string, folded: boolean, longest: number, widest: number): boolean {
    const key = `${folded ? 'i' : ''}\0${bucket(longest)}\0${bucket(widest)}\0${source}`
    let held = this.wildLines.get(key)
    if (held === undefined) {
      held = searchBacktracksWildly(source, folded, longest, widest)
      this.wildLines.set(key, held)
    }
    return held
  }
}
interface Stretch extends Range {
  long: boolean
}
const LONG_LINE = 2000
const bucket = (length: number): number => (length > 0 ? Math.ceil(Math.log2(length)) : 0)
function stretches(text: string, { from, to }: Range): Stretch[] {
  const out: Stretch[] = []
  let start = from
  let at = from
  while (at <= to) {
    const end = text.indexOf('\n', at)
    const stop = end === -1 ? to : Math.min(end, to)
    if (stop - at > LONG_LINE) {
      if (at > start) out.push({ from: start, to: at, long: false })
      out.push({ from: at, to: stop, long: true })
      start = stop
    }
    at = stop + 1
  }
  if (start < to || !out.length) out.push({ from: start, to, long: false })
  return out
}
function widestRun(text: string, from: number, to: number): number {
  let widest = 0
  let run = 0
  for (let at = from; at < to; at++) {
    const code = text.charCodeAt(at)
    if (code === 32 || code === 9 || code === 13 || code === 0xa0 || code === 0x3000) {
      run = 0
      continue
    }
    run += 1
    if (run > widest) widest = run
  }
  return widest
}
function found(pattern: RegExp, text: string, offset: number): Span[] {
  const out: Span[] = []
  pattern.lastIndex = 0
  for (;;) {
    const match = pattern.exec(text)
    if (!match) break
    const from = match.index
    const to = from + match[0].length
    if (to === from) {
      pattern.lastIndex = from + (pattern.unicode && (text.codePointAt(from) ?? 0) > 0xffff ? 2 : 1)
      continue
    }
    out.push({
      from: offset + from,
      to: offset + to,
      groups: Array.from({ length: match.length - 1 }, (_, index) => match[index + 1] ?? ''),
    })
    pattern.lastIndex = to
  }
  return out
}
