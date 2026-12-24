import { sharedEnd, sharedStart } from '@orden/markdown/edits'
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
  held: (base: Pieces, side: Pieces, other: Pieces) => readonly Pair[]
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
  let [to, until] = [one.length, other.length]
  for (let index = pairs.length - 1; index >= 0; index--) {
    const [at, there] = pairs[index] ?? [0, 0]
    const further = to - at - (until - there)
    const [last, end] = [at + Math.max(further, 0), there - Math.min(further, 0)]
    const [before, above] = pairs[index - 1] ?? []
    const stays = before === at - 1 && above === there - 1 && stuck(at, there) && !stuck(to, until)
    const slides = !stays && one[last]?.text === one[at]?.text && other[end]?.text === one[at]?.text
    ;[to, until] = slides ? [last, end] : [at, there]
    pairs[index] = [to, until]
  }
  return pairs
}
type Fits = (one: string, other: string) => number
function fitted(one: Pieces, other: Pieces, fits: Fits): Pair[] {
  const wide = other.length + 1
  const fit = new Float64Array(one.length * wide)
  const most = new Float64Array((one.length + 1) * wide)
  for (let at = one.length - 1; at >= 0; at--) {
    for (let there = other.length - 1; there >= 0; there--) {
      const here = at * wide + there
      const some = (fit[here] = fits(one[at]?.text ?? '', other[there]?.text ?? ''))
      const both = some && some + (most[here + wide + 1] ?? 0)
      most[here] = Math.max(both, most[here + wide] ?? 0, most[here + 1] ?? 0)
    }
  }
  const out: Pair[] = []
  let [at, there] = [0, 0]
  while (at < one.length && there < other.length) {
    const here = at * wide + there
    if (fit[here] && most[here] === fit[here] + (most[here + wide + 1] ?? 0)) out.push([at++, there++])
    else if (most[here] === most[here + wide]) at++
    else there++
  }
  return out
}
const LOOKED = 64
function paired(one: Pieces, other: Pieces, fits: Fits): Pair[] {
  const out: Pair[] = []
  let [at, there] = [0, 0]
  const pairs = alike(one, other)
  const [gone, come] = [new Set(pairs.map(([place]) => place)), new Set(pairs.map(([, place]) => place))]
  const mine = new Set(one.flatMap(({ text }, place) => (gone.has(place) ? [] : [text])))
  const theirs = new Set(other.flatMap(({ text }, place) => (come.has(place) ? [] : [text])))
  const near: Fits = (left, right) => (theirs.has(left) || mine.has(right) ? 0 : fits(left, right))
  for (const [to, until] of [...pairs, [one.length, other.length] as const]) {
    for (; at < to && there < until; at += LOOKED, there += LOOKED) {
      const [left, right] = [
        one.slice(at, Math.min(to, at + LOOKED)),
        other.slice(there, Math.min(until, there + LOOKED)),
      ]
      for (const [place, above] of fitted(left, right, near)) out.push([at + place, there + above])
    }
    if (to < one.length && until < other.length) out.push([to, until])
    at = to + 1
    there = until + 1
  }
  return out
}
function sideOf(base: Pieces, level: Level, side: Read, other: Read): Side {
  const held = new Map<number, Piece>()
  const added: Added[] = []
  let [after, here] = [-1, 0]
  for (const [before, until] of [
    ...level.held(base, side.pieces, other.pieces),
    [base.length, side.pieces.length] as const,
  ]) {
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
const OPENING = /^\s*(?:(?:>|#+|[-*+]|\d+[.)]|\[.\])\s+)*(?=\S)/
function says(was: string, now: string): boolean {
  const [had, has] = [was, now.replace(OPENING, '')].map((line) => read(tokens(line)).pieces) as [Pieces, Pieces]
  return alike(had, has).length < has.length
}
function merged(level: Level, base: string, local: string, remote: string): string {
  const [was, near, far] = [base, local, remote].map((text) => read(level.split(text))) as [Read, Read, Read]
  const [one, other] = [sideOf(was.pieces, level, near, far), sideOf(was.pieces, level, far, near)]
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
      const text = edited && says(piece.text, edited.text) && edited.text
      if (text) (left ? mine : theirs).push({ gap: edited.gap, text, after: at - 1, before: at, sticks: 0 })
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
    else
      say({
        gap,
        text: right.text === text ? left.text : level.both(text, left.text, right.text),
      })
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
function likeness(): Fits {
  const read = new Map<string, { counts: Map<string, number>; size: number; letters: number }>()
  const readOf = (text: string) => {
    const known = read.get(text)
    if (known) return known
    const list = tokens(text).filter((token) => token.trim())
    const counts = new Map<string, number>()
    for (const token of list) counts.set(token, (counts.get(token) ?? 0) + 1)
    const out = { counts, size: list.length, letters: lettersOf(list) }
    read.set(text, out)
    return out
  }
  return (one, other) => {
    const [mine, theirs] = [readOf(one), readOf(other)]
    let [shared, common] = [0, 0]
    for (const [token, many] of theirs.counts) {
      const both = Math.min(many, mine.counts.get(token) ?? 0)
      shared += both
      if (both) common += both * lettersIn(token)
    }
    const least = Math.min(mine.letters, theirs.letters)
    if (!least) return Number(shared === Math.min(mine.size, theirs.size))
    return common < least / 2 ? 0 : common
  }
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
    return gap === null || (isWordChar(before) && isWordChar(after)) ? ' ' : ''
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
function mended(one: string, other: string): boolean {
  const front = sharedStart(one, other)
  return 2 * (front + sharedEnd(one, other, front)) >= Math.max(one.length, other.length)
}
function goesOn(was: string, now: string): boolean {
  const [before, after] = [was, now].map((line) => tokens(line).filter(lettersIn)) as [string[], string[]]
  return !before.length || !after.length || after.some((token) => before.some((was) => mended(was, token)))
}
const lines: Level = {
  split: linesOf,
  held(base, side, other) {
    const fits = likeness()
    const both = new Set(other.map(({ text }) => text))
    const edits: Fits = (was, now) => (both.has(now) ? 0 : fits(was, now))
    let [at, there] = [0, 0]
    return [...paired(base, side, edits), [base.length, side.length] as const].flatMap(([to, until]) => {
      const even = to - at === until - there
      const out = Array.from({ length: even ? to - at : 0 }, (_, one) => [at + one, there + one] as const).filter(
        ([place, above]) =>
          goesOn(base[place]?.text ?? '', side[above]?.text ?? '') && !both.has(side[above]?.text ?? ''),
      )
      if (to < base.length && until < side.length) out.push([to, until])
      ;[at, there] = [to + 1, until + 1]
      return out
    })
  },
  same: (one, other) => paired(one, other, (mine, theirs) => Number(heldIn(mine, theirs) || heldIn(theirs, mine))),
  rows: true,
  both: (...sides) => merged(words, ...sides),
  between: (_, { gap }) => `\n${gap ?? ''}`,
}
const FOLD = '\v'
const FOLDED = /\v([\u2028\u2029]*)/g
const numbered = (at: number) => FOLD + at.toString(2).replace(/0/g, '\u2028').replace(/1/g, '\u2029')
interface Share {
  row: number
  own: number
  from: number
  letters: number
}
function shares(rows: readonly string[], others: readonly string[]): readonly Share[] {
  const written = (lines: readonly string[]) =>
    lines.flatMap((line, row) => (lettersOf(tokens(line)) ? [{ gap: null, text: line.trimEnd(), row }] : []))
  const [mine, theirs] = [written(rows), written(others)]
  const [known, seen] = [new Set(theirs.map(({ text }) => text)), new Set(mine.map(({ text }) => text))]
  const words = (lines: typeof mine, there: ReadonlySet<string>) =>
    lines.flatMap(({ text, row }) =>
      there.has(text)
        ? []
        : tokens(text).flatMap((one, at) => (lettersIn(one) ? [{ gap: null, text: one, row, at }] : [])),
    )
  const out: Share[] = []
  let [at, there] = [0, 0]
  for (const [to, until] of [...alike(mine, theirs), [mine.length, theirs.length] as const]) {
    const [left, right] = [words(mine.slice(at, to), known), words(theirs.slice(there, until), seen)]
    const held = new Map<string, Share>()
    for (const [one, other] of alike(left, right)) {
      const [row, own] = [left[one]?.row ?? 0, right[other]?.row ?? 0]
      const { from, letters } = held.get(`${row} ${own}`) ?? { from: right[other]?.at ?? 0, letters: 0 }
      held.set(`${row} ${own}`, { row, own, from, letters: letters + (left[one]?.text.length ?? 0) })
    }
    for (const share of held.values()) {
      const least = Math.min(lettersOf(tokens(rows[share.row] ?? '')), lettersOf(tokens(others[share.own] ?? '')))
      if (share.letters * 3 >= least) out.push(share)
    }
    const [one, other] = [mine[to], theirs[until]]
    if (one && other) out.push({ row: one.row, own: other.row, from: 0, letters: lettersOf(tokens(one.text)) })
    ;[at, there] = [to + 1, until + 1]
  }
  return out
}
function folded(rows: readonly string[], owners: ReadonlyMap<number, number>, breaks: string[]): string {
  const next = rows.map((_, row) => owners.get(row) ?? -1)
  for (let row = rows.length - 2; row >= 0; row--) if (next[row] === -1) next[row] = next[row + 1] ?? -1
  let [out, gap, last] = ['', '', -1]
  for (const [row, line] of rows.entries()) {
    const body = line.trimEnd()
    if (body) {
      const owner = next[row] === last ? last : (owners.get(row) ?? -1)
      const start = owner >= 0 && owner === last ? (OPENING.exec(body)?.[0].length ?? 0) : -1
      const by = gap + body.slice(0, Math.max(start, 0))
      if (start >= 0 && !breaks.includes(by)) breaks.push(by)
      out += start < 0 ? gap + body : numbered(breaks.indexOf(by)) + body.slice(start)
      gap = ''
      last = owner
    }
    gap += line.slice(body.length)
  }
  return out + gap
}
function partedAt(line: string, places: ReadonlyMap<number, string> = new Map()): string {
  return tokens(line).reduce((out, token, at, all) => {
    const opening = places.get(at)
    if (opening === undefined) return out + token
    const has = all.slice(at).join('').startsWith(opening)
    return `${out.trimEnd()}\n${has ? '' : opening}${token}`
  }, '')
}
export function mergedOn(base: string, local: string, remote: string): string {
  if (local === base || local === remote) return remote
  if (remote === base) return local
  if (!(base + local + remote).includes(FOLD)) {
    const [rows, ...sides] = [linesOf(base), linesOf(local), linesOf(remote)]
    const kept = sides.map((side) => shares(rows, side))
    const upTo = rows.map((_, row) => row)
    for (const [one, pairs] of kept.entries()) {
      const there = sides[1 - one] ?? []
      const across = (kept[1 - one] ?? []).map(({ row, own }) => [row, own] as const)
      const [ends, starts] = [new Map(across), new Map([...across].reverse())]
      const wroteBetween = (from: number, to: number) => {
        const [start, end] = [ends.get(from), starts.get(to)]
        if (start === undefined || end === undefined) return false
        const middle = new Set(rows.slice(from + 1, to))
        return there.slice(start + 1, end).some((line) => !middle.has(line) && lettersOf(tokens(line)))
      }
      const before = new Map<number, number>()
      const known = new Map<number, number>()
      for (const { own, letters } of pairs) known.set(own, (known.get(own) ?? 0) + letters)
      const wroteIn = (row: number) => there[ends.get(row) ?? -1]?.trimEnd() !== rows[row]?.trimEnd()
      const joined = new Map<number, Map<number, string>>()
      for (const { row, own, from: at } of pairs) {
        const from = before.get(own) ?? row
        before.set(own, row)
        if (from === row) continue
        if (!wroteBetween(from, row)) for (let on = from; on < row; on++) upTo[on] = Math.max(upTo[on] ?? on, row)
        else if (
          wroteIn(from) &&
          !/^\s*\|/.test(rows[row] ?? '') &&
          known.get(own) === lettersOf(tokens(sides[one]?.[own] ?? ''))
        )
          joined.set(
            own,
            (joined.get(own) ?? new Map<number, string>()).set(at, OPENING.exec(rows[row] ?? '')?.[0] ?? ''),
          )
      }
      if (joined.size) {
        const text = (sides[one] ?? []).map((line, own) => partedAt(line, joined.get(own))).join('')
        return one ? mergedOn(base, local, text) : mergedOn(base, text, remote)
      }
    }
    const group: number[] = []
    let [end, start] = [-1, -1]
    for (const [row, last] of upTo.entries()) {
      if (row > end) start = row
      group.push(start)
      end = Math.max(end, last)
    }
    const breaks: string[] = []
    const was = folded(rows, new Map(group.entries()), breaks)
    const [mine = '', theirs = ''] = sides.map((side, one) => {
      const owners = new Map((kept[one] ?? []).map(({ row, own }) => [own, group[row] ?? -1]))
      return folded(side, owners, breaks)
    })
    const whole = (_: string, at: string) =>
      breaks[parseInt(at.replaceAll('\u2028', '0').replaceAll('\u2029', '1'), 2)] ?? ''
    if (breaks.length) return mergedOn(was, mine, theirs).replace(FOLDED, whole)
  }
  const both = (...cells: [string, string, string]) => merged(words, ...cells)
  const { text, ends } = metMatter(base, remote, local) ?? { text: '', ends: { base: 0, older: 0, newer: 0 } }
  const body = [base.slice(ends.base), local.slice(ends.newer), remote.slice(ends.older)] as const
  return text + merged(lines, ...withTables(...body, both))
}
