import { metMatter } from '@orden/markdown/matter'
import { coder, inCommon, linesOf, type Pair } from '@orden/rooms/diff'
import { HELD_WHOLE } from './merge3'
import { withTables } from './tables'
import { charAt, charBefore, isWordChar, tokens } from '@orden/rooms/words'

interface Piece {
  gap: string | null
  text: string
}
type Pieces = readonly Piece[]
interface Read {
  lead: string
  pieces: Pieces
  tail: string
}
interface Added extends Piece {
  after: number
  before: number
  sticks: number
  met?: boolean
}
interface Side extends Read {
  held: Map<number, Piece>
  added: Added[]
}
type Pairs<T extends Piece = Piece> = (one: readonly T[], other: readonly T[]) => readonly Pair[]
interface Level {
  split: (text: string) => readonly string[]
  held: Pairs
  same: Pairs<Added>
  rows: boolean
  both: (base: string, one: string, other: string) => string
  between: (left: string, piece: Piece) => string
}
function read(list: readonly string[]): Read {
  const pieces: Piece[] = []
  let [lead, gap, end] = ['', '', '']
  for (const piece of list) {
    if (piece.trim()) {
      end = piece.endsWith('\n') ? '\n' : ''
      if (!pieces.length) lead = gap
      pieces.push({ gap: pieces.length ? gap : null, text: piece.slice(0, piece.length - end.length) })
      gap = ''
    } else gap += piece
  }
  return { lead, pieces, tail: end + gap }
}
function alike(one: Pieces, other: Pieces, sticks = false): readonly Pair[] {
  const coded = coder()
  const codes = (pieces: Pieces) => Int32Array.from(pieces, ({ text }) => coded(text))
  const pairs = inCommon(codes(one), codes(other))
  const stuck = (at: number, there: number) => sticks && one[at]?.gap === '' && other[there]?.gap === ''
  const loose: boolean[] = []
  let [from, start] = [-1, -1]
  for (const [at, there] of pairs) {
    const [before, above] = [at - from, there - start]
    const next = before === above && before === 1
    loose.push(next ? !!loose.at(-1) && !stuck(at, there) : before !== above)
    ;[from, start] = [at, there]
  }
  let [to, until] = [one.length, other.length]
  for (let index = pairs.length - 1; index >= 0; index--) {
    const [at, there] = pairs[index] ?? [0, 0]
    const further = to - at - (until - there)
    const [last, end] = [at + Math.max(further, 0), there - Math.min(further, 0)]
    const slides =
      (stuck(to, until) || loose[index]) && one[last]?.text === one[at]?.text && other[end]?.text === one[at]?.text
    ;[to, until] = slides ? [last, end] : [at, there]
    pairs[index] = [to, until]
  }
  return pairs
}
const LOOKED = 8
function paired(one: Pieces, other: Pieces, fits: (one: string, other: string) => number): Pair[] {
  const out: Pair[] = []
  let [at, there] = [0, 0]
  const pairs = alike(one, other)
  const [gone, come] = [new Set(pairs.map(([place]) => place)), new Set(pairs.map(([, place]) => place))]
  const mine = new Set(one.flatMap(({ text }, place) => (gone.has(place) ? [] : [text])))
  const theirs = new Set(other.flatMap(({ text }, place) => (come.has(place) ? [] : [text])))
  for (const [to, until] of [...pairs, [one.length, other.length] as const]) {
    for (; there < until && at < to; there++) {
      const right = other[there]?.text ?? ''
      let [best, most] = [-1, 0]
      for (let place = at; place < Math.min(to, at + LOOKED); place++) {
        const left = one[place]?.text ?? ''
        const fit = theirs.has(left) || mine.has(right) ? 0 : fits(left, right)
        if (fit > most) [best, most] = [place, fit]
      }
      if (best < 0) continue
      out.push([best, there])
      at = best + 1
    }
    if (to < one.length && until < other.length) out.push([to, until])
    at = to + 1
    there = until + 1
  }
  return out
}
function sideOf(base: Pieces, level: Level, text: string): Side {
  const side = read(level.split(text))
  const held = new Map<number, Piece>()
  const added: Added[] = []
  let [after, here] = [-1, 0]
  for (const [before, until] of [...level.held(base, side.pieces), [base.length, side.pieces.length] as const]) {
    const [own, piece] = [side.pieces.slice(here, until), side.pieces[until]]
    const marks = !level.rows && !own.some(({ text }) => lettersIn(text))
    let [left, right] = [here, until]
    while (marks && left < until && side.pieces[left]?.gap === '') left++
    while (marks && right > here && side.pieces[right]?.gap === '') right--
    for (const [at, { gap, text }] of own.entries()) {
      const sticks = Number(here + at >= right) - Number(here + at < left)
      added.push({ gap: level.rows ? gap : (gap ?? piece?.gap ?? null), text, after, before, sticks })
    }
    if (piece) held.set(before, piece)
    after = before
    here = until + 1
  }
  return { ...side, held, added }
}
function chosen(was: string | null, one: string | null, other: string | null): string | null {
  if (one === null || other === null) return one ?? other
  return one === was || (other !== was && other.length > one.length) ? other : one
}
function earlier(one: Added, other: Added): boolean {
  const opens = ({ gap }: Added) => Number(!!gap?.includes('\n'))
  const first = other.after - one.after || other.before - one.before || opens(other) - opens(one)
  return (first || other.sticks - one.sticks || one.sticks) >= 0
}
function together(one: readonly Added[], other: readonly Added[], same: Pairs<Added>): Pieces {
  if (!one.length || !other.length) return [...one, ...other]
  const out: Piece[] = []
  let opened = false
  const put = ({ gap, text }: Piece, sticks: number) => {
    out.push({ gap: opened ? '' : gap, text })
    opened = sticks > 0
  }
  let [at, there] = [0, 0]
  const pairs = same(one, other).filter(([to, until]) => !one[to]?.met && !other[until]?.met)
  for (const [to, until] of [...pairs, [one.length, other.length] as const]) {
    while (at < to || there < until) {
      const [mine, theirs] = [at < to ? one[at] : undefined, there < until ? other[there] : undefined]
      const next = mine && theirs ? (earlier(mine, theirs) ? mine : theirs) : (mine ?? theirs)
      if (next === mine) at++
      else there++
      if (next) put(next, next.sticks)
    }
    const [mine, theirs] = [one[to], other[until]]
    if (mine && theirs) {
      const fuller = theirs.text.trim().length - mine.text.trim().length || theirs.text.length - mine.text.length
      put({ gap: chosen('', mine.gap, theirs.gap), text: (fuller < 0 ? mine : theirs).text }, mine.sticks)
    }
    at = to + 1
    there = until + 1
  }
  return out
}
function movedIn(base: Pieces, { held, added }: Side, still: Side): Map<number, Added> {
  const places = new Map<string, Added[]>()
  for (const one of [...added].reverse()) {
    const same = places.get(one.text) ?? []
    places.set(one.text, same)
    same.push(one)
  }
  const out = new Map<number, Added>()
  for (const [at, { text }] of base.entries()) {
    const place = held.has(at) ? undefined : (places.get(still.held.get(at)?.text ?? text) ?? places.get(text))?.pop()
    if (place) out.set(at, place)
  }
  return out
}
function movedOnce(base: Pieces, one: Side, other: Side): void {
  const [mine, theirs] = [movedIn(base, one, other), movedIn(base, other, one)]
  const twice = new Set<Added>()
  for (const [at, place] of theirs) {
    const first = mine.get(at)
    if (!first || (first.after === place.after && first.before === place.before)) continue
    first.gap = chosen('', first.gap, place.gap)
    twice.add(place)
  }
  other.added = other.added.filter((place) => !twice.has(place))
  for (const [moved, still, also] of [
    [mine, other, theirs],
    [theirs, one, mine],
  ] as const) {
    for (const [at, place] of moved) {
      place.met = !also.has(at)
      place.text = still.held.get(at)?.text ?? place.text
      still.held.delete(at)
    }
  }
}
function merged(level: Level, base: string, local: string, remote: string): string {
  const was = read(level.split(base))
  const [one, other] = [sideOf(was.pieces, level, local), sideOf(was.pieces, level, remote)]
  if (level.rows) movedOnce(was.pieces, one, other)
  let [first, said, last, blank] = ['', '', '', '']
  const more = (old: string | null, now?: string | null) =>
    level.rows && now ? now.slice(old?.length ?? Infinity) : ''
  const say = (piece: Piece) => {
    said += (said && level.between(last, piece)) + piece.text
    last = piece.text
  }
  let [mine, theirs]: [Added[], Added[]] = [[], []]
  let [here, there] = [0, 0]
  for (let at = 0; at <= was.pieces.length; at++) {
    for (let next = one.added[here]; next && next.after < at; next = one.added[++here]) mine.push(next)
    for (let next = other.added[there]; next && next.after < at; next = other.added[++there]) theirs.push(next)
    const [piece, left, right] = [was.pieces[at], one.held.get(at), other.held.get(at)]
    if (piece && !(left && right)) {
      const edited = left ?? right
      const text = edited && edited.text !== piece.text && level.both(piece.text, edited.text, '')
      if (text) (left ? mine : theirs).push({ gap: edited.gap, text, after: at - 1, before: at + 1, sticks: 0 })
      else blank += more(piece.gap, edited?.gap)
      continue
    }
    together(mine, theirs, level.same).forEach(say)
    mine = []
    theirs = []
    if (!piece || !left || !right) break
    const { text } = piece
    const now = chosen(piece.gap, left.gap, right.gap)
    const gap = blank ? (now ?? '') + blank : now
    if (!said) first = more(piece.gap, gap)
    blank = ''
    if (left.text === text || left.text === right.text) say({ gap, text: right.text })
    else say({ gap, text: right.text === text ? left.text : level.both(text, left.text, right.text) })
  }
  const around = (which: 'lead' | 'tail') =>
    chosen(
      was[which],
      ...([one, other].map((side) => (side.pieces.length ? side[which] : null)) as [string, string]),
    ) ?? ''
  return said || !was.pieces.length ? around('lead') + first + said + around('tail') : ''
}
const lettersIn = (text: string) => (/^[\p{L}\p{N}]/u.test(text) ? text.length : 0)
const lettersOf = (texts: readonly string[]) => texts.reduce((sum, text) => sum + lettersIn(text), 0)
function akin(one: string, other: string): number {
  const [mine, theirs] = [one, other].map((text) => tokens(text).filter((token) => token.trim())) as [
    string[],
    string[],
  ]
  const left = new Map<string, number>()
  for (const text of mine) left.set(text, (left.get(text) ?? 0) + 1)
  const shared = theirs.filter((text) => {
    const many = left.get(text) ?? 0
    left.set(text, many - 1)
    return many > 0
  })
  const least = Math.min(lettersOf(mine), lettersOf(theirs))
  const share = least ? lettersOf(shared) / least : Number(shared.length === Math.min(mine.length, theirs.length))
  return share < 0.5 ? 0 : share
}
const words: Level = {
  split: tokens,
  held(base, side) {
    const pairs = alike(base, side, true)
    const marks = base.filter(({ text }) => !lettersIn(text)).length
    return pairs.length === Math.min(marks, side.length) || pairs.some(([at]) => lettersIn(base[at]?.text ?? ''))
      ? pairs
      : []
  },
  same(one, other) {
    const pairs = alike(one, other).filter(
      ([at, there]) => lettersIn(one[at]?.text ?? '') || one[at]?.sticks === other[there]?.sticks,
    )
    const whole = pairs.length === Math.min(one.length, other.length)
    return whole || lettersOf(pairs.map(([at]) => one[at]?.text ?? '')) >= HELD_WHOLE ? pairs : []
  },
  rows: false,
  both: (_, one) => one,
  between(left, { gap, text }) {
    if (gap) return gap
    const [before, after] = [charBefore(left, left.length), charAt(text, 0)]
    if (isWordChar(before) && isWordChar(after)) return ' '
    return gap === null && !/\p{L}/u.test(before + after) ? ' ' : ''
  },
}
const inWord = (text: string, at: number) => isWordChar(charBefore(text, at)) && isWordChar(charAt(text, at))
function heldIn(some: string, other: string): boolean {
  const these = some.trim()
  const from = other.length - other.trimStart().length
  const to = other.trimEnd().length
  for (let at = other.indexOf(these); at !== -1; at = other.indexOf(these, at + 1)) {
    if (inWord(other, at) || inWord(other, at + these.length)) continue
    if (at === from || at + these.length === to || these.length >= HELD_WHOLE) return true
  }
  return false
}
const lines: Level = {
  split: linesOf,
  held(base, side) {
    let [at, there] = [0, 0]
    return [...paired(base, side, akin), [base.length, side.length] as const].flatMap(([to, until]) => {
      const even = to - at === until - there
      const out = Array.from({ length: even ? to - at : 0 }, (_, one) => [at + one, there + one] as const)
      if (to < base.length && until < side.length) out.push([to, until])
      ;[at, there] = [to + 1, until + 1]
      return out
    })
  },
  same: (one, other) => paired(one, other, (mine, theirs) => Number(heldIn(mine, theirs) || heldIn(theirs, mine))),
  rows: true,
  both(base, one, other) {
    const was = new Set(tokens(base).filter(lettersIn))
    const wrote = (side: string) => {
      const now = tokens(side).filter(lettersIn)
      return was.size > 0 && now.length > 0 && !now.some((token) => was.has(token))
    }
    const apart = wrote(one) && wrote(other) && !heldIn(one, other) && !heldIn(other, one)
    return apart ? `${one}\n${other}` : merged(words, base, one, other)
  },
  between: (_, { gap }) => `\n${gap ?? ''}`,
}
export function mergedOn(base: string, local: string, remote: string): string {
  if (local === base || local === remote) return remote
  if (remote === base) return local
  const both = (...cells: [string, string, string]) => merged(words, ...cells)
  const { text, ends } = metMatter(base, remote, local) ?? { text: '', ends: { base: 0, older: 0, newer: 0 } }
  const body = [base.slice(ends.base), local.slice(ends.newer), remote.slice(ends.older)] as const
  return text + merged(lines, ...withTables(...body, both))
}
