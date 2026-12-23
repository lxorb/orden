import { edits, inCommon, type Pair } from './diff'
import { applied, type Edit, reach, type Span } from './merge3'
import { charAt, HELD_WHOLE, isWordChar, ONE_PASSAGE, wordEnd, wordStart } from './words'

const MOST_COMPARED = 4_000
const MOST_BY_WORD = 50_000
const NEAR = 1_000
const NONE = -1
const UNSPACED = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]`
const WORDS = new RegExp(String.raw`${UNSPACED}|(?:(?!${UNSPACED})[\p{L}\p{N}\p{M}_])+|(\S)\1*`, 'gu')
const LINES = /\S(?:[^\n]*\S)?/g
interface Word {
  text: string
  at: number
  end: number
}
interface Text {
  text: string
  words: readonly Word[]
}
interface Side extends Text {
  kept: readonly Pair[]
  found: ReadonlyMap<number, number>
  known: ReadonlyMap<number, number>
}
interface Change {
  text: string
  list: readonly Edit[]
}
interface Place {
  base?: number
  mine?: number
  theirs?: number
  point?: number
  lead?: string
  trail?: string
}
interface Run {
  places: Place[]
  point: number
  turn: number
}

function read(text: string, by: RegExp): Text {
  const words: Word[] = [{ text: '', at: 0, end: 0 }]
  for (const { 0: word, index } of text.matchAll(by)) words.push({ text: word, at: index, end: index + word.length })
  words.push({ text: '', at: text.length, end: text.length })
  return { text, words }
}
function gapBefore({ text, words }: Text, at: number): string {
  return text.slice(words[at - 1]?.end ?? 0, words[at]?.at)
}
function filled(pairs: readonly Pair[], start: Pair, end: Pair, between: (from: Pair, to: Pair) => Pair[]): Pair[] {
  const out: Pair[] = []
  let from = start
  for (const pair of pairs) {
    for (const one of between(from, pair)) out.push(one)
    out.push(pair)
    from = [pair[0] + 1, pair[1] + 1]
  }
  return [...out, ...between(from, end)]
}
function wordsInCommon(one: Text, other: Text, from: Pair, to: Pair): Pair[] {
  const many = [to[0] - from[0], to[1] - from[1]]
  if (many.some((count) => count === 0 || count > MOST_COMPARED)) return []
  const said = (side: Text, start: number, end: number) => side.words.slice(start, end).map((word) => word.text)
  return inCommon(said(one, from[0], to[0]), said(other, from[1], to[1])).map(([a, b]) => [from[0] + a, from[1] + b])
}
function sideOf(base: Text, { text, list }: Change, by: RegExp): Side {
  const side = read(text, by)
  const starts = new Map(side.words.slice(1, -1).map((word, at) => [word.at, at + 1]))
  const kept: Pair[] = [[0, 0]]
  let shift = 0
  let next = 0
  for (const [at, word] of base.words.entries()) {
    for (let edit = list[next]; edit && edit.to <= word.at; edit = list[++next]) {
      shift += edit.insert.length - (edit.to - edit.from)
    }
    const there = starts.get(word.at + shift)
    const cut = (list[next]?.from ?? Infinity) < word.end
    if (!cut && there !== undefined && word.text && side.words[there]?.text === word.text) kept.push([at, there])
  }
  kept.push([base.words.length - 1, side.words.length - 1])
  const end: Pair = [base.words.length, side.words.length]
  const found = new Map(filled(kept, [0, 0], end, (from, to) => wordsInCommon(base, side, from, to)))
  return { ...side, kept, found, known: new Map([...found].map(([at, there]) => [there, at])) }
}
function linesIn(side: Text, from: number, to: number): { text: string; at: number; many: number }[] {
  const out: { text: string; at: number; many: number }[] = []
  const breaks = (at: number) => at === 1 || at === side.words.length - 1 || gapBefore(side, at).includes('\n')
  let start = from
  for (let at = from; at < to; at++) {
    if (breaks(at)) start = at
    if (!breaks(start) || !breaks(at + 1)) continue
    out.push({ text: side.text.slice(side.words[start]?.at, side.words[at]?.end), at: start, many: at + 1 - start })
  }
  return out
}
function passages(mine: Text, theirs: Text, from: Pair, to: Pair, short: boolean): Pair[] {
  const words = wordsInCommon(mine, theirs, from, to)
  const [first, last] = [words[0], words.at(-1)]
  if (!first || !last) return []
  const size = (pairs: readonly Pair[]) => pairs.reduce((sum, [at]) => sum + (mine.words[at]?.text.length ?? 0), 0)
  const starts = first[0] === from[0] && first[1] === from[1]
  const ends = last[0] === to[0] - 1 && last[1] === to[1] - 1
  const held = words.length === Math.min(to[0] - from[0], to[1] - from[1])
  if (short && held && (starts || ends || size(words) >= HELD_WHOLE)) return words
  const runs: Pair[][] = []
  for (const pair of words) {
    const open = runs.at(-1)
    const near = open?.at(-1)
    if (open && near && near[0] + 1 === pair[0] && near[1] + 1 === pair[1]) open.push(pair)
    else runs.push([pair])
  }
  return runs.filter((run) => size(run) + run.length - 1 > ONE_PASSAGE).flat()
}
function saidByBoth(mine: Text, theirs: Text, from: Pair, to: Pair, short: boolean): Pair[] {
  if (from[0] === to[0] || from[1] === to[1]) return []
  const [here, there] = [linesIn(mine, from[0], to[0]), linesIn(theirs, from[1], to[1])].map((lines) =>
    lines.filter((line) => short || line.text.length > ONE_PASSAGE),
  )
  if (!here || !there) return []
  const alike = inCommon(
    here.map((line) => line.text),
    there.map((line) => line.text),
  )
  const lines = alike.flatMap(([one, other]) => {
    const [line, same] = [here[one], there[other]]
    return Array.from({ length: line?.many ?? 0 }, (_, at): Pair => [(line?.at ?? 0) + at, (same?.at ?? 0) + at])
  })
  return filled(lines, from, to, (start, end) => passages(mine, theirs, start, end, short))
}
function fromBase({ words, kept, known }: Side, shared: ReadonlySet<number | undefined>): Map<number, number> {
  const out = new Map(kept.map(([at, there]) => [there, at]))
  let old: Pair[] = []
  let fresh = 0
  for (const there of words.keys()) {
    const at = known.get(there)
    if (out.has(there)) {
      if (old.length >= fresh) for (const [one, was] of old) out.set(one, was)
      old = []
      fresh = 0
    } else if (at !== undefined) old.push([there, at])
    else if (!shared.has(there)) fresh++
  }
  return out
}
function wider(one: string, other: string): string {
  const breaks = (gap: string) => gap.split('\n').length
  return breaks(other) > breaks(one) || (breaks(other) === breaks(one) && other.length > one.length) ? other : one
}
function ownWords(whose: 'mine' | 'theirs', base: Text, side: Side, other: Side, both: readonly Place[]) {
  const origins = fromBase(side, new Set(both.map((place) => place[whose])))
  const others = new Set(both.map((place) => place[whose === 'mine' ? 'theirs' : 'mine']))
  const stands = (at: number): boolean => {
    const there = other.found.get(side.known.get(at) ?? NONE)
    return there === undefined ? !origins.has(at) : whose === 'mine' || others.has(there)
  }
  let from = 0
  let point = 0
  const upTo = (to: number): Place[][] => {
    const runs: Place[][] = []
    let open = false
    for (let at = from; at < to; at++) {
      const stand = stands(at)
      if (stand && !open) runs.push([])
      if (stand) runs.at(-1)?.push({ [whose]: at, point })
      point = Math.max(point, (origins.get(at) ?? NONE) + 1)
      open = stand && !origins.has(at)
    }
    return runs
  }
  const runOf = (places: Place[]): Run => {
    const [first, last] = [places[0], places.at(-1)]
    const start = first?.[whose] ?? 0
    const run = { places, point: first?.point ?? 0, turn: 0 }
    const gap = gapBefore(base, run.point)
    const [lead, trail] = [gapBefore(side, start), gapBefore(side, (last?.[whose] ?? 0) + 1)]
    if (start === 1 || lead.includes('\n')) run.turn = !trail.includes('\n') ? 3 : wider(gap, lead) === gap ? 1 : 2
    const [left, right] = [other.found.get(run.point - 1), other.found.get(run.point)]
    if (left === undefined || right !== left + 1 || !first || !last) return run
    const changed = gapBefore(other, right)
    if (changed !== gap && trail === gap) last.trail = changed
    else if (changed !== gap && lead === gap) first.lead = changed
    return run
  }
  return (place: Place): Run[] => {
    const to = place[whose] ?? 0
    const runs = upTo(to).map(runOf)
    from = to + 1
    point = Math.max(point, (place.base ?? origins.get(to) ?? NONE) + 1)
    return runs
  }
}
function joined(places: readonly Place[], base: Text, mine: Text, theirs: Text): string {
  const near = (side: Text, one: number | undefined, other: number | undefined) =>
    one !== undefined && other === one + 1 ? gapBefore(side, other) : null
  const around = (place: Place, on: 0 | 1) =>
    wider(
      place.mine === undefined ? '' : gapBefore(mine, place.mine + on),
      place.theirs === undefined ? '' : gapBefore(theirs, place.theirs + on),
    )
  const gapOf = (one: Place, other: Place): string => {
    const known = near(base, one.base, other.base)
    const [here, there] = [near(mine, one.mine, other.mine), near(theirs, one.theirs, other.theirs)]
    if (here !== null && there !== null) return there === known ? here : here === known ? there : wider(here, there)
    if (here !== null || there !== null) return one.trail ?? other.lead ?? here ?? there ?? ''
    const [left, right] = [around(one, 1), around(other, 0)]
    if (one.mine === 0) return left
    if (other.mine === mine.words.length - 1) return right
    if (one.point !== undefined && left === gapBefore(base, one.point)) return right
    if (other.point !== undefined && right === gapBefore(base, other.point)) return left
    return wider(left, right)
  }
  const textOf = (place: Place) =>
    (place.mine === undefined ? theirs.words[place.theirs ?? 0] : mine.words[place.mine])?.text ?? ''
  const letters = (place: Place) => isWordChar(charAt(textOf(place), 0))
  const out: string[] = []
  for (const [index, place] of places.entries()) {
    const last = places[index - 1]
    if (last) out.push(gapOf(last, place) || (letters(last) && letters(place) ? ' ' : ''))
    out.push(textOf(place))
  }
  return out.join('')
}
function mergedWords(was: string, local: Change, remote: Change): string {
  const by = Math.max(was.length, local.text.length, remote.text.length) > MOST_BY_WORD ? LINES : WORDS
  const base = read(was, by)
  const [mine, theirs] = [sideOf(base, local, by), sideOf(base, remote, by)]
  const start: Pair = [0, 0]
  const end: Pair = [mine.words.length - 1, theirs.words.length - 1]
  const known = [...mine.found].flatMap(([at, here]): Pair[] => {
    const there = theirs.found.get(at)
    return there === undefined ? [] : [[here, there]]
  })
  let next = 0
  const between = (from: Pair, to: Pair): Pair[] => {
    const kept: Pair[] = []
    for (let pair = known[next]; pair && pair[0] < to[0]; pair = known[++next]) {
      if (pair[0] >= from[0] && pair[1] >= from[1] && pair[1] < to[1]) kept.push(pair)
    }
    return filled(kept, from, to, (one, other) => saidByBoth(mine, theirs, one, other, true))
  }
  const long = [start, ...saidByBoth(mine, theirs, [1, 1], end, false), end]
  const both = filled(long, start, end, between).map(([here, there]): Place => {
    const at = mine.known.get(here)
    return { mine: here, theirs: there, ...(at === theirs.known.get(there) && at !== undefined ? { base: at } : {}) }
  })
  const own = [ownWords('mine', base, mine, theirs, both), ownWords('theirs', base, theirs, mine, both)]
  const places: Place[] = []
  for (const place of both) {
    const runs = own.flatMap((upTo) => upTo(place))
    runs.sort((one, other) => one.point - other.point || one.turn - other.turn)
    for (const run of runs) for (const one of run.places) places.push(one)
    places.push(place)
  }
  return joined(places, base, mine, theirs)
}
function changesOf(base: string, list: readonly Edit[]): (span: Span) => Change {
  let next = 0
  return ({ from, to }) => {
    const here: Edit[] = []
    for (let edit = list[next]; edit && edit.to <= to; edit = list[++next]) {
      here.push({ from: edit.from - from, to: edit.to - from, insert: edit.insert })
    }
    return { text: applied(base.slice(from, to), here), list: here }
  }
}
function around(base: string, edit: Edit): Span {
  const lines = reach(base, edit)
  const [from, to] = [wordStart(base, edit.from - NEAR), wordEnd(base, edit.to + NEAR)]
  return { from: Math.max(0, lines.from - 1, from), to: Math.min(lines.to, to) }
}
export function mergedOn(base: string, local: string, remote: string): string {
  const lists = [edits(base, local, 'semantic'), edits(base, remote, 'semantic')] as const
  const spans: Span[] = []
  for (const span of lists.flatMap((list) => list.map((edit) => around(base, edit))).sort((a, b) => a.from - b.from)) {
    const last = spans.at(-1)
    if (last && !base.slice(last.to, span.from).trim()) last.to = Math.max(last.to, span.to)
    else spans.push(span)
  }
  const [mineIn, theirsIn] = [changesOf(base, lists[0]), changesOf(base, lists[1])]
  let out = ''
  let at = 0
  for (const span of spans) {
    const [was, mine, theirs] = [base.slice(span.from, span.to), mineIn(span), theirsIn(span)]
    out += base.slice(at, span.from)
    if (mine.text === was || mine.text === theirs.text) out += theirs.text
    else out += theirs.text === was ? mine.text : mergedWords(was, mine, theirs)
    at = span.to
  }
  return out + base.slice(at)
}
