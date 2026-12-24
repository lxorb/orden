import { readProperties } from '@orden/markdown/properties'
import { metMatter } from '@orden/markdown/matter'
import { closesFence, fenceMark } from '@orden/markdown/fences'
import { type Block, blocksOf, contentOf } from './blocks'
import { edits, remembering, wordEdits } from '@orden/rooms/diff'
import {
  analyse,
  type Analysis,
  type Edit,
  type Meeting,
  type Settle,
  sharedPoints,
  type Span,
  type Whose,
  written,
} from './merge3'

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
  newer: Whose
  asks: 'size' | 'block' | null
}
export interface Divergence {
  verdict: Verdict
  overlaps: readonly Overlap[]
  resolution: string | null
  broken: Broken | null
  settled: 'newer' | 'both'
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
  const shared = (edit: Edit) =>
    analysis.identical.some((one) => one.from === edit.from && one.to === edit.to && one.insert === edit.insert)
  const mine = analysis.local.filter((edit) => !shared(edit))
  const theirs = analysis.remote.filter((edit) => !shared(edit))
  for (const block of blocksOf(base)) {
    for (const [gone, kept] of [
      [analysis.local, theirs],
      [analysis.remote, mine],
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
function fenceOpen(text: string): boolean {
  let open: string | null = null
  for (const line of text.split('\n')) {
    const clean = line.replace(/\r$/, '')
    if (open) {
      if (closesFence(clean, open)) open = null
    } else {
      open = fenceMark(clean)
    }
  }
  return open !== null
}
function brokenBy(local: string, remote: string, merges: readonly string[]): Broken | null {
  if (frontMatterParses(local) && frontMatterParses(remote)) {
    if (merges.some((merge) => !frontMatterParses(merge))) return 'front-matter'
  }
  if (!fenceOpen(local) && !fenceOpen(remote)) {
    if (merges.some(fenceOpen)) return 'fence'
  }
  return null
}
export function distance(one: string, other: string): number {
  return edits(one, other, 'operations').reduce((sum, edit) => sum + (edit.to - edit.from) + edit.insert.length, 0)
}
function resolved(base: string, analysis: Analysis, settle: (meeting: Meeting) => Settle, merged: string): string {
  const order = new Map<number, Whose>()
  const write = () => written(base, analysis, { settle, first: (at) => order.get(at) ?? 'local' })
  let best = write()
  let cost = distance(merged, best)
  for (const point of sharedPoints(analysis)) {
    if (cost === 0) break
    order.set(point, 'remote')
    const text = write()
    const far = distance(merged, text)
    if (far < cost) {
      best = text
      cost = far
    } else {
      order.delete(point)
    }
  }
  return best
}
const RUN = 4
const WORD = /[\p{L}\p{N}]/u
type Counts = Map<string, number>
function counted(items: Iterable<string>): Counts {
  const counts: Counts = new Map()
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1)
  return counts
}
function* runsIn(text: string): Generator<string> {
  for (const line of text.split('\n')) {
    const bare = line.replace(/[^\p{L}\p{N}]+/gu, '')
    for (let at = 0; at + RUN <= bare.length; at++) yield bare.slice(at, at + RUN)
  }
}
const runsOf = (text: string) => counted(runsIn(text))
const wordsOf = (text: string) => counted(text.split(/\s+/).filter(Boolean))
const linesOf = (text: string) => counted(text.split('\n'))
function moreThan(known: readonly Counts[], now: Counts, least = 1): number {
  let over = 0
  for (const [item, count] of now) {
    if (count < least) continue
    over += Math.max(0, count - known.reduce((high, one) => Math.max(high, one.get(item) ?? 0), 0))
  }
  return over
}
const repeated = (known: readonly Counts[], merge: string) => moreThan(known, runsOf(merge), 2)
function dropped(base: string, sides: readonly string[], text: string): number {
  const before = wordsOf(base)
  const added = new Set(sides.flatMap((side) => [...wordsOf(side).keys()].filter((word) => !before.has(word))))
  const kept = (word: string) =>
    text.includes(word) ||
    Array.from({ length: word.length - 3 }, (_, at) => at + 2).some(
      (at) => text.includes(word.slice(0, at)) && text.includes(word.slice(at)),
    )
  return [...added].filter((word) => !kept(word)).length
}
function rewritten(base: string, side: string, words: (edit: Edit) => string): string {
  let out = ''
  let at = 0
  for (const edit of edits(base, side, 'semantic')) {
    out += base.slice(at, edit.from) + words(edit)
    at = edit.to
  }
  return out + base.slice(at)
}
function withoutWord(text: string, word: string): string {
  const parts = text.split(/(\s+)/)
  const at = parts.indexOf(word)
  if (at < 0) return text
  const space = parts[at + 1] !== undefined ? at + 1 : at - 1
  return parts.filter((_, index) => index !== at && index !== space).join('')
}
function putTwice(
  base: string,
  local: string,
  remote: string,
  older: Whose,
  resolution: string,
): { local: string; remote: string } | null {
  const [mine, theirs] = older === 'local' ? [local, remote] : [remote, local]
  const moved = [...wordsOf(resolution).keys()].filter((word) => {
    if (!/[\p{L}\p{N}]/u.test(word)) return false
    const [inBase = 0, inMine = 0, inTheirs = 0] = [base, mine, theirs].map((text) => spoken(text, word))
    return inBase > 0 && inMine <= inBase && inTheirs <= inBase && spoken(resolution, word) > Math.max(inMine, inTheirs)
  })
  const theirInserts = edits(base, theirs, 'semantic')
  const fixed = rewritten(base, mine, (edit) => {
    let words = edit.insert
    for (const word of moved) words = withoutWord(words, word)
    for (const other of theirInserts) {
      if (other.from !== edit.from || other.to !== edit.to) continue
      const ahead = overlapOf(other.insert, words)
      const behind = ahead === null ? overlapOf(words, other.insert) : null
      if (ahead !== null) words = (/^\s*/.exec(words)?.[0] ?? '') + words.slice(ahead.length).replace(/^[ \t]+/, '')
      else if (behind !== null)
        words = words.slice(0, words.length - behind.length).replace(/[ \t]+$/, '') + (/\s*$/.exec(words)?.[0] ?? '')
    }
    return words
  })
  if (fixed === mine) return null
  return older === 'local' ? { local: fixed, remote } : { local, remote: fixed }
}
function ledTwice(base: string, local: string, remote: string): string | null {
  const [mine, theirs] = [edits(base, local, 'semantic'), edits(base, remote, 'semantic')]
  let out = ''
  let at = 0
  for (const edit of mine) {
    const other = theirs.find((one) => one.from === edit.from)
    if (!other?.insert || !edit.insert) continue
    if (other.to === edit.to && other.insert === edit.insert) continue
    const most = Math.max(edit.insert.length, other.insert.length)
    const lead = leadOf(local.slice(startIn(edit.from, mine)), remote.slice(startIn(edit.from, theirs)), most)
    if (lead === null) continue
    out += base.slice(at, edit.from) + lead
    at = edit.from
  }
  return out ? out + base.slice(at) : null
}
function leadOf(one: string, other: string, most: number): string | null {
  let at = 0
  while (at < most && at < one.length && one.charAt(at) === other.charAt(at)) at++
  const apart = (text: string) => !(WORD.test(text.charAt(at - 1)) && WORD.test(text.charAt(at)))
  while (at > 0 && !(apart(one) && apart(other))) at--
  const lead = one.slice(0, at)
  return lead.replace(/[^\p{L}\p{N}]+/gu, '').length >= RUN ? lead : null
}
const MOST_PAIRS = 250_000
function common(
  one: readonly string[],
  other: readonly string[],
  late: boolean,
  weight: (word: string) => number,
): Set<number> {
  const width = other.length + 1
  const table = new Uint32Array((one.length + 1) * width)
  for (let at = 1; at <= one.length; at++) {
    for (let there = 1; there <= other.length; there++) {
      table[at * width + there] =
        one[at - 1] === other[there - 1]
          ? (table[(at - 1) * width + there - 1] ?? 0) + weight(one[at - 1] ?? '')
          : Math.max(table[(at - 1) * width + there] ?? 0, table[at * width + there - 1] ?? 0)
    }
  }
  const out = new Set<number>()
  let at = one.length
  let there = other.length
  while (at > 0 && there > 0) {
    if (one[at - 1] === other[there - 1]) {
      out.add(--at)
      there--
      continue
    }
    const skip = (table[(at - 1) * width + there] ?? 0) - (table[at * width + there - 1] ?? 0)
    if (skip > 0 || (skip === 0 && late)) at--
    else there--
  }
  return out
}
function only(text: string, keep: (index: number) => boolean): string {
  const tokens = [...text.matchAll(/\S+/g)]
  const most = (gaps: readonly string[], last: boolean) =>
    gaps.reduce((best, gap) => {
      const lines = (one: string) => one.split('\n').length
      return lines(gap) > lines(best) || (last && lines(gap) === lines(best)) ? gap : best
    })
  let out = ''
  let gaps = [text.slice(0, tokens[0]?.index ?? text.length)]
  for (const [index, token] of tokens.entries()) {
    if (keep(index)) {
      out += most(gaps, false) + token[0]
      gaps = []
    }
    const end = token.index + token[0].length
    gaps.push(text.slice(end, tokens[index + 1]?.index ?? text.length))
  }
  return out ? out + most(gaps, true) : ''
}
function sharedTwice(base: string, local: string, remote: string): { bases: (string | null)[]; met: Span[] } {
  const sides = [edits(base, local, 'semantic'), edits(base, remote, 'semantic')] as const
  const all = sides
    .flatMap((list, side) => list.map((edit) => ({ edit, side })))
    .sort((a, b) => a.edit.from - b.edit.from)
  const groups: (typeof all)[] = []
  let reach = 0
  for (const one of all) {
    const last = groups.at(-1)
    if (last && !WORD.test(base.slice(reach, one.edit.from))) {
      last.push(one)
      reach = Math.max(reach, one.edit.to)
    } else {
      groups.push([one])
      reach = one.edit.to
    }
  }
  const words = (list: readonly Edit[]) => list.flatMap((edit) => edit.insert.split(/\s+/).filter(Boolean))
  const known = wordsOf(base)
  const weight = (word: string) => (known.has(word) ? 1 : 256)
  const puts: Edit[][] = [[], [], [], []]
  const met: Span[] = []
  for (const group of groups) {
    const lists = [0, 1].map((side) => group.filter((one) => one.side === side).map((one) => one.edit))
    const said = lists.map(words)
    const [ours = [], others = []] = said
    if (!ours.length || !others.length || ours.length * others.length > MOST_PAIRS) continue
    let shared = false
    for (const side of [0, 1]) {
      const own = said[side] ?? []
      const early = common(own, said[1 - side] ?? [], false, weight)
      const matched = new Set([...common(own, said[1 - side] ?? [], true, weight)].filter((at) => early.has(at)))
      const lines = (lists[side] ?? []).flatMap((edit, index) =>
        edit.insert.split('\n').flatMap((line, row) =>
          line
            .split(/\s+/)
            .filter(Boolean)
            .map((_, word) => `${String(index)}:${String(row)}:${edit.insert.includes('\n') ? '' : String(word)}`),
        ),
      )
      const partial = new Set(lines.filter((_, at) => !matched.has(at)))
      const kept = new Set([...matched].filter((at) => !partial.has(lines[at] ?? '')))
      for (const [loose, chosen] of [kept, matched].entries()) {
        if (loose && chosen.size === kept.size) continue
        const letters = [...chosen].map((at) => own[at] ?? '').join('')
        if (letters.replace(/[^\p{L}\p{N}]+/gu, '').length < RUN) continue
        shared = true
        let offset = 0
        for (const edit of lists[side] ?? []) {
          const start = offset
          offset += words([edit]).length
          const insert = only(edit.insert, (index) => chosen.has(start + index))
          if (insert) puts[side + 2 * loose]?.push({ from: edit.from, to: edit.from, insert })
        }
      }
    }
    const fresh = (list: readonly string[]) => wordsOf(list.filter((word) => !known.has(word)).join(' '))
    const there = fresh(others)
    const alike = [...fresh(ours)].map(([word, count]) => word.repeat(Math.min(count, there.get(word) ?? 0)))
    const copied = alike.join('').replace(/[^\p{L}\p{N}]+/gu, '').length >= RUN
    if (!shared && !copied) continue
    let span = {
      from: group.reduce((low, one) => Math.min(low, one.edit.from), Infinity),
      to: group.reduce((high, one) => Math.max(high, one.edit.to), -Infinity),
    }
    for (let grew = copied; grew;) {
      grew = false
      for (const { edit } of all) {
        if (intersects(edit, span)) continue
        const gap = edit.from >= span.to ? base.slice(span.to, edit.from) : base.slice(edit.to, span.from)
        if (gap.split(/\s+/).filter(Boolean).length > 1) continue
        span = { from: Math.min(span.from, edit.from), to: Math.max(span.to, edit.to) }
        grew = true
      }
    }
    met.push(span)
  }
  const placed = (list: readonly Edit[]) => {
    let out = ''
    let at = 0
    for (const put of list) {
      const left = WORD.test(base.charAt(put.from - 1)) && WORD.test(put.insert.charAt(0)) ? ' ' : ''
      const right = WORD.test(put.insert.slice(-1)) && WORD.test(base.charAt(put.from)) ? ' ' : ''
      out += base.slice(at, put.from) + left + put.insert + right
      at = put.from
    }
    return out + base.slice(at)
  }
  return { bases: puts.map((list) => (list.length ? placed(list) : null)), met }
}
function overlapOf(first: string, then: string): string | null {
  for (let length = Math.min(first.length, then.length); length > 0; length--) {
    const piece = then.slice(0, length)
    if (!first.endsWith(piece)) continue
    if (piece.replace(/\s+/g, '').length < RUN) return null
    const next = then.charAt(length)
    if (next === '' || /\s/.test(next)) return piece
  }
  return null
}
export function diverge(base: string, local: string, remote: string, times: Times, merged?: string): Divergence {
  const newer: Whose = times.local >= times.remote ? 'local' : 'remote'
  const [last, first] = newer === 'local' ? [local, remote] : [remote, local]
  const matter = metMatter(base, first, last)
  if (!matter) return divergeWords(base, local, remote, times, merged)
  const { text, ends, taken } = matter
  const cut = { base: ends.base, [newer]: ends.newer, [newer === 'local' ? 'remote' : 'local']: ends.older } as Record<
    Whose | 'base',
    number
  >
  const at = (words: string, side: keyof typeof cut) => text + words.slice(cut[side])
  const body = divergeWords(at(base, 'base'), at(local, 'local'), at(remote, 'remote'), times)
  const moved = (span: Span, side: keyof typeof cut) => {
    const by = cut[side] - text.length
    return { from: Math.max(0, span.from + by), to: Math.max(0, span.to + by) }
  }
  const written = { base: { from: 0, to: cut.base }, local: { from: 0, to: cut.local } }
  const over: Overlap = { ...written, remote: { from: 0, to: cut.remote }, size: text.length, newer, asks: null }
  return {
    ...body,
    verdict: body.verdict === 'clean' ? 'minor' : body.verdict,
    overlaps: [
      ...(taken ? [over] : []),
      ...body.overlaps.map((one) => ({
        ...one,
        base: moved(one.base, 'base'),
        local: moved(one.local, 'local'),
        remote: moved(one.remote, 'remote'),
      })),
    ],
  }
}
function divergeWords(base: string, local: string, remote: string, times: Times, merged?: string): Divergence {
  if (times.local >= times.remote) return remembering(() => settledOf(base, local, remote, times, merged))
  const turned = remembering(() => settledOf(base, remote, local, { local: times.remote, remote: times.local }, merged))
  const other = (side: Whose): Whose => (side === 'local' ? 'remote' : 'local')
  return {
    ...turned,
    overlaps: turned.overlaps.map((one) => ({ ...one, local: one.remote, remote: one.local, newer: other(one.newer) })),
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
function settledOf(base: string, local: string, remote: string, times: Times, merged?: string): Divergence {
  const first = divergeOnce(base, local, remote, times, merged)
  if (first.resolution === null) return first
  const [words, runs] = [[local, remote].map(wordsOf), [local, remote].map(runsOf)]
  const twiceIn = (text: string) => [moreThan(words, wordsOf(text)), repeated(runs, text)]
  if (twiceIn(first.resolution).every((over) => over === 0)) return first
  const said = (text: string, owed: readonly string[]) => [
    within(base, [local, remote], text) + unsaid(base, owed, text),
    ...twiceIn(text),
  ]
  const older: Whose = times.local > times.remote ? 'remote' : 'local'
  const twice = putTwice(base, local, remote, older, first.resolution)
  const led = ledTwice(base, local, remote)
  const newer: Whose = older === 'local' ? 'remote' : 'local'
  const shared = sharedTwice(base, local, remote)
  const [mine, theirs] = shared.met.length
    ? [edits(base, local, 'semantic'), edits(base, remote, 'semantic')]
    : [[], []]
  const cut = shared.met.filter((span) =>
    [...mine, ...theirs].some((edit) => intersects(edit, span) && WORD.test(base.slice(edit.from, edit.to))),
  )
  const back = (text: string) =>
    rewritten(base, text, (edit) =>
      cut.some((span) => intersects(edit, span)) ? base.slice(edit.from, edit.to) : edit.insert,
    )
  const fixes = [
    ...(twice ? [{ base, ...twice }] : []),
    ...[led, ...(newer === 'local' ? shared.bases : [1, 0, 3, 2].map((at) => shared.bases[at] ?? null))].flatMap(
      (one) => (one === null ? [] : [{ base: one, local, remote }]),
    ),
  ]
  const yielded = cut.length ? { base, local, remote, [older]: back(older === 'local' ? local : remote) } : null
  if (yielded) fixes.push(yielded)
  let best = first.resolution
  let settled = first.settled
  for (const fixed of fixes) {
    const again = divergeOnce(fixed.base, fixed.local, fixed.remote, times, merged)
    if (again.resolution === null || losers(again).some((side) => !losers(first).includes(side))) continue
    const owed = fixed === yielded ? [newer === 'local' ? local : remote] : [local, remote]
    if (cutsLines(base, owed, first.resolution, again.resolution)) continue
    if (losesWords(base, owed, first.resolution, again.resolution)) continue
    if (anew(words, again.resolution) > anew(words, first.resolution)) continue
    const now = said(again.resolution, owed)
    const was = said(best, owed)
    const at = now.findIndex((one, index) => one !== was[index])
    if (at < 0 || (now[at] ?? 0) > (was[at] ?? 0)) continue
    best = again.resolution
    settled = again.settled
  }
  if (best === first.resolution || !shared.met.length) return { ...first, resolution: best, settled }
  const met = shared.met.map((span) => ({
    base: span,
    local: spanIn(span, mine),
    remote: spanIn(span, theirs),
    size: sizeOver(span, [...mine, ...theirs]),
    newer,
    asks: null,
  }))
  return {
    ...first,
    verdict: first.verdict === 'clean' ? 'minor' : first.verdict,
    overlaps: [...first.overlaps, ...met].sort((a, b) => a.base.from - b.base.from),
    resolution: best,
    settled,
  }
}
function unsaid(base: string, sides: readonly string[], text: string): number {
  const before = wordsOf(base)
  const said = wordsOf(text)
  const apart = (word: string): boolean =>
    Array.from({ length: Math.max(0, word.length - 3) }, (_, at) => at + 2).some(
      (at) => said.has(word.slice(0, at)) && (said.has(word.slice(at)) || apart(word.slice(at))),
    )
  let lost = 0
  for (const side of sides) {
    for (const word of wordsOf(side).keys()) {
      if (before.has(word)) continue
      lost += Math.max(0, spoken(side, word) - Math.max(spoken(text, word), apart(word) ? 1 : 0))
    }
  }
  return lost
}
function spoken(text: string, word: string): number {
  return word.length > 3 ? text.split(word).length - 1 : text.split(/\s+/).filter((said) => said === word).length
}
function within(base: string, sides: readonly string[], text: string): number {
  const texts = [base, ...sides]
  const vocabulary = new Set(texts.flatMap((one) => one.split(/\s+/)).filter((word) => WORD.test(word)))
  let over = 0
  for (const word of vocabulary) {
    const was = spoken(base, word)
    const allowed = sides.reduce((sum, one) => sum + Math.max(0, spoken(one, word) - was), was)
    over += Math.max(0, spoken(text, word) - allowed)
  }
  return over
}
function beyond(base: string, sides: readonly string[], text: string): number {
  const before = wordsOf(base)
  const known = sides.map(wordsOf)
  let over = 0
  for (const [word, count] of wordsOf(text)) {
    const was = before.get(word) ?? 0
    const allowed = known.reduce((sum, one) => sum + Math.max(0, (one.get(word) ?? 0) - was), was)
    if (allowed) over += Math.max(0, count - allowed)
  }
  return over
}
function anew(sides: readonly Counts[], text: string): number {
  return text.split(/\s+/).filter((word) => word && !sides.some((side) => side.has(word))).length
}
function losers(divergence: Divergence): Whose[] {
  const both = divergence.settled === 'both'
  return (['local', 'remote'] as const).filter(
    (side) => both || divergence.overlaps.some((overlap) => overlap.newer !== side),
  )
}
function losesWords(base: string, sides: readonly string[], before: string, after: string): boolean {
  const old = wordsOf(base)
  return sides.some((side) =>
    [...wordsOf(side)].some(
      ([word, count]) =>
        !old.has(word) &&
        (spoken(after, word) < Math.min(count, spoken(before, word)) ||
          (before.includes(word) && !after.includes(word))),
    ),
  )
}
function linesWritten(base: string, side: string): Counts {
  const wrote = new Uint8Array(side.length)
  let shift = 0
  for (const edit of edits(base, side, 'semantic')) {
    const at = edit.from + shift
    wrote.fill(1, at, at + edit.insert.length)
    shift += edit.insert.length - (edit.to - edit.from)
  }
  let start = 0
  const theirs = side.split('\n').filter((line) => {
    const from = start
    start += line.length + 1
    const letters = line.split('').flatMap((one, at) => (WORD.test(one) ? [wrote[from + at]] : []))
    return letters.length > 0 && letters.every((one) => one === 1)
  })
  return counted(theirs)
}
function cutsLines(base: string, sides: readonly string[], before: string, after: string): boolean {
  const old = linesOf(base)
  const held = linesOf(before)
  const kept = linesOf(after)
  const theirs = new Set(sides.flatMap((side) => side.split('\n')))
  const within = (line: string) =>
    [...kept.keys()].filter(
      (other) => other !== line && theirs.has(other) && inOrder(line.split(/\s+/), other.split(/\s+/)),
    ).length
  return sides.some((side) =>
    [...linesWritten(base, side)].some(([line, count]) => {
      if (old.has(line)) return false
      return (kept.get(line) ?? 0) + within(line) < Math.min(count, held.get(line) ?? 0)
    }),
  )
}
function inOrder(words: readonly string[], other: readonly string[]): boolean {
  let at = 0
  for (const word of other) if (word === words[at]) at++
  return at === words.length
}
function unglued(text: string, sides: readonly string[]): { text: string; torn: number } {
  const words = [...new Set(sides.flatMap((side) => side.split(/\s+/)).filter(Boolean))]
  const known = new Set(words)
  const piece = (part: string) =>
    known.has(part) ||
    words.some(
      (word) =>
        (word.startsWith(part) && known.has(word.slice(part.length))) ||
        (word.endsWith(part) && known.has(word.slice(0, -part.length))),
    )
  const apart = (token: string): string | null => {
    for (let at = 2; at <= token.length - 2; at++) {
      const [left, right] = [token.slice(0, at), token.slice(at)]
      if (piece(left) && piece(right)) return `${left} ${right}`
      const rest = known.has(left) ? apart(right) : null
      if (rest) return `${left} ${rest}`
    }
    return null
  }
  let torn = 0
  const out = text.replace(/\S+/g, (token) => {
    if (piece(token)) return token
    const parts = apart(token)
    if (parts === null) torn += 1
    return parts ?? token
  })
  return { text: out, torn }
}
function divergeOnce(base: string, local: string, remote: string, times: Times, merged?: string): Divergence {
  const newer: Whose = times.local > times.remote ? 'local' : 'remote'
  const analysis = analyse(base, local, remote)
  const overlaps: Overlap[] = analysis.meetings.map((meeting: Meeting) => {
    const full = fuller(base, meeting)
    return {
      base: meeting.base,
      local: spanIn(meeting.base, analysis.local),
      remote: spanIn(meeting.base, analysis.remote),
      size: meeting.size,
      newer: full ?? newer,
      asks: full === null && meeting.size > CONTESTED ? 'size' : null,
    }
  })
  for (const span of rewrittenBlocks(base, analysis)) {
    const meeting = overlaps.find((overlap) => overlap.base.from < span.to && span.from < overlap.base.to)
    if (meeting) {
      meeting.asks ??= 'block'
      continue
    }
    overlaps.push({
      base: span,
      local: spanIn(span, analysis.local),
      remote: spanIn(span, analysis.remote),
      size: sizeOver(span, [...analysis.local, ...analysis.remote]),
      newer,
      asks: 'block',
    })
  }
  overlaps.sort((a, b) => a.base.from - b.base.from)
  const write = (settle: (meeting: Meeting) => Settle) =>
    merged === undefined
      ? [written(base, analysis, { settle }), written(base, analysis, { settle, first: () => 'remote' })]
      : [resolved(base, analysis, settle, merged)]
  let checked = write((meeting) => fuller(base, meeting) ?? newer)
  let settled: Divergence['settled'] = 'newer'
  let torn = false
  if (overlaps.length) {
    const crdt = merged === undefined ? undefined : unglued(merged, [base, local, remote]).text
    let kept = crdt === undefined ? write(() => 'both') : [crdt]
    if (merged !== undefined && crdt !== undefined) {
      const over = (text: string) => {
        const apart = unglued(text, [base, local, remote])
        return beyond(base, [local, remote], apart.text) + apart.torn
      }
      const sides = [local, remote].map(runsOf)
      if (repeated(sides, crdt) || over(merged)) {
        const both = resolved(base, analysis, () => 'both', merged)
        const worse = over(merged) - over(both)
        if (worse > 0 || (worse === 0 && repeated(sides, both) < repeated(sides, crdt))) kept = [both]
      }
    }
    const lines = new Set([base, local, remote].flatMap((text) => text.split('\n')))
    const novel = (texts: readonly string[]) =>
      texts
        .map((text) => text.split('\n').filter((line) => !lines.has(line)).length)
        .reduce((high, one) => Math.max(high, one), -Infinity)
    const lost = (texts: readonly string[]) =>
      texts.map((text) => dropped(base, [local, remote], text)).reduce((high, one) => Math.max(high, one), -Infinity)
    const known = [local, remote, ...kept].map(runsOf)
    if (checked.some((text) => repeated(known, text)) && lost(kept) <= lost(checked)) {
      if (novel(kept) <= novel(checked)) {
        checked = kept
        settled = 'both'
      } else torn = true
    }
  }
  const resolution = checked[0] ?? ''
  const broken = brokenBy(local, remote, checked)
  const asks = torn || broken !== null || overlaps.some((overlap) => overlap.asks !== null)
  const verdict: Verdict = asks ? 'diverged' : overlaps.length ? 'minor' : 'clean'
  return {
    verdict,
    overlaps,
    resolution: verdict === 'diverged' ? null : resolution,
    broken,
    settled,
  }
}
function fuller(base: string, meeting: Meeting): Whose | null {
  const blank = (list: readonly Edit[]) =>
    list.every((edit) => !edit.insert && !/[\p{L}\p{N}]/u.test(base.slice(edit.from, edit.to)))
  const wrote = (list: readonly Edit[]) => list.some((edit) => edit.insert.trim())
  if (blank(meeting.local) && wrote(meeting.remote)) return 'remote'
  if (blank(meeting.remote) && wrote(meeting.local)) return 'local'
  const [mine] = meeting.local
  const [theirs] = meeting.remote
  if (meeting.local.length !== 1 || meeting.remote.length !== 1 || !mine || !theirs) return null
  if (mine.from !== mine.to || theirs.from !== theirs.to) return null
  const here = mine.insert.trim()
  const there = theirs.insert.trim()
  if (!here || !there) return null
  if (there.includes(here)) return 'remote'
  if (here.includes(there)) return 'local'
  return null
}
const MOST_EXCERPT = 480
const CONTEXT = 80
function passage(text: string, span: Span): Span {
  const lineFrom = span.from === 0 ? 0 : text.lastIndexOf('\n', span.from - 1) + 1
  const newline = text.indexOf('\n', span.to)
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
    const mine = edits(base, local, 'semantic')
    const theirs = edits(base, remote, 'semantic')
    const edit = [...mine, ...theirs].sort((a, b) => a.from - b.from)[0]
    if (!edit) return { local: { text: '', marks: [] }, remote: { text: '', marks: [] } }
    first = {
      base: edit,
      local: spanIn(edit, mine),
      remote: spanIn(edit, theirs),
      size: 0,
      newer: 'remote',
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
