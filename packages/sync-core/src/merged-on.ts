import { metMatter } from '@orden/markdown/matter-met'
import { akin, alike, lettersIn, linesOf, type Pair, paired } from '@orden/rooms/diff'
import { holds, nothingLost, type Passage, type Piece, type Pieces, type Texts, type Units } from './both-stand'
import { HELD_WHOLE } from './merge3'
import { withTables } from './tables'
import { tokens } from '@orden/rooms/words'

type Placed = Piece & { part: number; zone: number; first: boolean; of: Pieces }
interface Read {
  lead: string
  pieces: Pieces
  tail: string
}
type Three = [Read, Read, Read]
interface Added extends Piece {
  after: number
  before: number
  sticks: number
}
interface Side extends Read {
  held: Map<number, Piece>
  added: Added[]
}
type Pairs<T extends Piece = Piece> = (one: readonly T[], other: readonly T[]) => readonly Pair[]
type Doubt = () => void
interface Level {
  split: (text: string) => readonly string[]
  held: Pairs
  same: Pairs<Added>
  rows: boolean
  units: Units
  both: (base: string, one: string, other: string, doubt: Doubt) => string
  between: (left: string, piece: Piece) => string
}
function read(list: readonly string[]): Read {
  const pieces: Piece[] = []
  let [lead, gap] = ['', '']
  for (const piece of list) {
    if (piece.trim()) {
      if (!pieces.length) lead = gap
      pieces.push({ gap: pieces.length ? gap : null, text: piece.replace(/\n$/, ''), row: pieces.length })
      gap = piece.endsWith('\n') ? '\n' : ''
    } else gap += piece
  }
  return { lead, pieces, tail: gap }
}
const inLine = (gap: string | null) => gap !== null && !gap.includes('\n')
const openingOf = (text: string) =>
  /^([\s>]*)((?:(?:[-*+>]|#+|\d+[.)])\s+)*)((?:\[[ xX]\]\s+)?)/.exec(`${text.trimEnd()} `)?.slice(1) ?? []
const marksIn = (text: string) => Math.min(openingOf(text).join('').length, text.length)
const without = (open: string, text: string) =>
  text.slice(text.startsWith(open) ? open.length : marksIn(text.slice(0, open.trim() ? marksIn(open) + 1 : 0)))
type Word = Piece & { row: number; at: number }
function wordsIn({ text }: Piece, row: number): Word[] {
  let [at, end] = [0, 0]
  return tokens(text).flatMap((token) => {
    const word = { gap: null, text: token, row, at }
    end += token.length
    if (lettersIn(token) || !token.trim()) at = end
    return lettersIn(token) ? [word] : []
  })
}
function kept(base: Pieces, side: Pieces) {
  const [mine, theirs] = [base.map(wordsIn), side.map(wordsIn)]
  const places = new Map(mine.flat().map((word, at) => [word, at]))
  let [row, line] = [0, 0]
  const pairs = [...among(base, side, wordy), [base.length, side.length] as const].flatMap(([to, until]) => {
    const [left, right] = [mine.slice(row, to).flat(), theirs.slice(line, until).flat()]
    const same = mine[to]?.map((word, at) => [word, theirs[until]?.[at]]) ?? []
    ;[row, line] = [to + 1, until + 1]
    return [...alike(left, right).map(([one, other]) => [left[one], right[other]]), ...same] as [Word, Word][]
  })
  const fits = new Map<string, number>()
  let [last, before]: (Word | undefined)[] = []
  let next = 0
  return pairs.flatMap(([here, there]) => {
    const at = places.get(here) ?? 0
    const rows = `${String(here.row)} ${String(there.row)}`
    if (!fits.has(rows)) fits.set(rows, akin(base[here.row]?.text ?? '', side[there.row]?.text ?? ''))
    if (!fits.get(rows)) return []
    const met = { here, there, at, from: next, one: last?.row === here.row, line: before?.row === there.row }
    ;[last, before, next] = [here, there, at + 1]
    return [met]
  })
}
interface Cut {
  at: number
  open: string
}
function cut(line: Piece, cuts: readonly Cut[] = []): Piece[] {
  let [from, gap, open] = [0, line.gap, '']
  return [...cuts, { at: Infinity, open: '' }].map((next) => {
    const words = next.at < Infinity ? line.text.slice(from, next.at).trimEnd() : line.text.slice(from)
    const piece = { ...line, gap, text: open + words, open, line }
    ;[from, gap, open] = [next.at, line.text.slice(from + words.length, next.at), next.open]
    return piece
  })
}
function evened(texts: Three): Three {
  const base = texts[0].pieces
  const everyRow = ({ pieces }: Read) => {
    let [at, there] = [0, 0]
    return [...alike(base, pieces), [base.length, pieces.length] as const].every(([to, until]) => {
      const held = to === at || (to - at === 1 && until - there === 1)
      ;[at, there] = [to + 1, until + 1]
      return held
    })
  }
  if (texts.every(everyRow)) return texts
  const words = texts.map(({ pieces }) => kept(base, pieces))
  const rows = words.map((list) => new Set(list.map(({ here }) => here.row)))
  const breaks = words.flat().filter(({ here, one, line }) => one && !line && rows.every((all) => all.has(here.row)))
  const broken = new Set(breaks.map(({ at }) => at))
  return texts.map((text, side): Read => {
    const cuts = text.pieces.map((): Cut[] => [])
    for (const { here, there, at, from, one, line } of words[side] ?? []) {
      let next = from
      while (next < at && !broken.has(next)) next++
      if (!line || (one && !broken.has(next))) continue
      cuts[there.row]?.push({ at: there.at, open: one ? '' : (base[here.row]?.text.slice(0, here.at) ?? '') })
    }
    return { ...text, pieces: text.pieces.flatMap((piece, row) => cut(piece, cuts[row])) }
  }) as Three
}
function sideOf(base: Pieces, level: Level, side: Read): Side {
  const held = new Map<number, Piece>()
  const added: Added[] = []
  let [after, here] = [-1, 0]
  for (const [before, until] of [...heldBy(level, base, side.pieces), [base.length, side.pieces.length] as const]) {
    const [own, piece] = [side.pieces.slice(here, until), side.pieces[until]]
    const marks = !level.rows && !own.some(({ text }) => lettersIn(text))
    let [left, right] = [here, until]
    while (marks && left < until && side.pieces[left]?.gap === '') left++
    while (marks && right > here && side.pieces[right]?.gap === '') right--
    for (const [at, one] of own.entries()) {
      const sticks = Number(here + at >= right) - Number(here + at < left)
      added.push({ ...one, gap: level.rows ? one.gap : (one.gap ?? piece?.gap ?? null), after, before, sticks })
    }
    if (piece) held.set(before, piece)
    after = before
    here = until + 1
  }
  return { ...side, held, added }
}
function chosen(was: string | null, one: string | null, other: string | null): string | null {
  if (one === null || other === null) return one ?? other
  const longer = other.length - one.length || Number(other > one)
  return one === was || (other !== was && longer > 0) ? other : one
}
function earlier(one: Added, other: Added): boolean {
  const opens = ({ gap }: Added) => Number(!!gap?.includes('\n', 1))
  const first = other.after - one.after || other.before - one.before || opens(other) - opens(one)
  return (first || other.sticks - one.sticks || one.sticks) >= 0
}
const past = (text: string, held: string) => text.slice(text.indexOf(held.trim()) + held.trim().length)
function together(one: readonly Added[], other: readonly Added[], same: Pairs<Added>): Pieces {
  if (!one.length || !other.length) return [...one, ...other]
  const out: Piece[] = []
  let opened = false
  const put = (piece: Piece, sticks: number) => {
    out.push(opened ? { ...piece, gap: '' } : piece)
    opened = sticks > 0
  }
  let [at, there, rest, short] = [0, 0, '', one]
  for (const [to, until] of [...same(one, other), [one.length, other.length] as const]) {
    while (at < to || there < until) {
      const [mine, theirs] = [at < to ? one[at] : undefined, there < until ? other[there] : undefined]
      const next = mine && theirs ? (earlier(mine, theirs) ? mine : theirs) : (mine ?? theirs)
      if (next === mine) at++
      else there++
      if (next && short === (next === mine ? one : other) && heldIn(next.text, rest)) rest = past(rest, next.text)
      else if (next) put(next, next.sticks)
    }
    const [mine, theirs] = [one[to], other[until]]
    if (mine && theirs) {
      const fuller = theirs.text.trim().length - mine.text.trim().length || theirs.text.length - mine.text.length
      put({ ...(fuller < 0 ? mine : theirs), gap: chosen('', mine.gap, theirs.gap) }, mine.sticks)
      short = fuller < 0 ? other : one
      rest = fuller < 0 ? past(mine.text, theirs.text) : past(theirs.text, mine.text)
    }
    at = to + 1
    there = until + 1
  }
  return out
}
function movedOnce(base: Pieces, one: Side, other: Side, far: boolean): void {
  const nowIn = (still: Side, at: number, text: string) => {
    const now = still.held.get(at)?.text
    return now === text || (now && (!far || akin(text, now))) ? now : undefined
  }
  const [mine, theirs] = [one, other].map(({ held, added }, side) => {
    const [places, still] = [placesOf(added, () => true), side ? one : other]
    const out = new Map<number, Added>()
    for (const [at, { text, spot }] of base.entries()) {
      const moved = held.has(at) ? undefined : added[places.get(text)?.shift() ?? -1]
      if (moved && (lettersIn(text) ? far || spot === moved.spot : far && nowIn(still, at, text))) out.set(at, moved)
    }
    return out
  })
  const gone = new Set<Added>()
  for (const [at, { text }] of base.entries()) {
    const [here, there] = [mine?.get(at), theirs?.get(at)]
    const [moved, still] = [there ?? here, there ? one : other]
    if (!moved) continue
    const now = nowIn(still, at, text)
    if (now) moved.text = now
    else gone.add(moved)
    if (now) still.held.delete(at)
  }
  for (const side of [one, other]) side.added = side.added.filter((place) => !gone.has(place))
}
type Takes = (piece: Piece, at: number) => boolean
const wordy: Takes = ({ text }) => lettersIn(text) > 0
const textsOf = (pieces: Pieces) => new Set<string | undefined>(pieces.filter(wordy).map(({ text }) => text))
function placesOf(pieces: Pieces, takes: Takes): Map<string, number[]> {
  const out = new Map<string, number[]>()
  for (const [at, piece] of pieces.entries()) {
    if (!takes(piece, at)) continue
    const places = out.get(piece.text) ?? []
    out.set(piece.text, places)
    places.push(at)
  }
  return out
}
function heldBy(level: Level, base: Pieces, side: Pieces): Pair[] {
  const out: Pair[] = []
  const [known, said] = [base, side].map((pieces) => placesOf(pieces, wordy))
  const often = (text: string, all?: Map<string, number[]>) => all?.get(text)?.length ?? 0
  const fewer = (text: string, by: number) => !lettersIn(text) || (often(text, known) - often(text, said)) * by > 0
  let [at, there] = [0, 0]
  while (at < base.length || there < side.length) {
    const part = Math.min(base[at]?.part ?? Infinity, side[there]?.part ?? Infinity)
    const [from, start] = [at, there]
    while (at < base.length && (base[at]?.part ?? 0) <= part) at++
    while (there < side.length && (side[there]?.part ?? 0) <= part) there++
    if (at - from === 1 && there - start === 1 && base[from]?.text === side[start]?.text) {
      out.push([from, start])
      continue
    }
    for (const [one, two] of level.held(base.slice(from, at), side.slice(start, there))) {
      const [was, now] = [base[from + one], side[start + two]]
      if (!was || !now) continue
      const edited = !now.shared && fewer(was.text, 1) && fewer(now.text, -1)
      if (was.text === now.text || edited) out.push([from + one, start + two])
    }
  }
  return out
}
interface Met {
  at: number
  to: number
  from: number | undefined
}
function among(one: Pieces, other: Pieces, takes: Takes): Pair[] {
  if (!one.length || !other.length) return []
  const [here, there] = [one, other].map((pieces) =>
    pieces.flatMap((piece, at) => (takes(piece, at) ? [{ at, piece }] : [])),
  )
  const [left = [], right = []] = [here, there].map((list) => list?.map(({ piece }) => piece))
  return alike(left, right).map(([at, to]) => [here?.[at]?.at ?? 0, there?.[to]?.at ?? 0])
}
const inBoth = ([, one, other]: Texts, takes: Takes): Met[] =>
  among(one, other, takes).map(([at, to]) => ({ at, to, from: undefined }))
function inAll([base, one, other]: Texts): Met[] {
  const [mine, old] = [new Map(alike(base, one)), alike(base, other)]
  const met = old.flatMap(([from, to]) => (mine.has(from) ? [{ at: mine.get(from) ?? 0, to, from }] : []))
  if (met.length === old.length) return met
  const listed = old.flatMap(([from]) => base[from] ?? [])
  const places = placesOf(base, wordy)
  const again = among(listed, one, ({ text }) => places.get(text)?.length === 1)
  if (again.length < met.length) return met
  return again.map(([place, at]) => ({ at, to: old[place]?.[1] ?? 0, from: old[place]?.[0] }))
}
function metIn(three: Texts, [step, ...finer]: readonly ((three: Texts) => Met[])[]): Met[] {
  const [base, one, other] = three
  if (!step || !one.length || !other.length) return []
  let [was, here, there] = [0, 0, 0]
  return [...step(three), { at: one.length, to: other.length, from: base.length }].flatMap((met) => {
    const [old, mine, theirs] = [was, here, there]
    ;[was, here, there] = [(met.from ?? was - 1) + 1, met.at + 1, met.to + 1]
    const between = [base.slice(old, met.from), one.slice(mine, met.at), other.slice(theirs, met.to)] as const
    const inner = metIn(between, finer).map(({ at, to, from }) => ({
      at: at + mine,
      to: to + theirs,
      from: from === undefined ? from : from + old,
    }))
    return met.at < one.length ? [...inner, met] : inner
  })
}
function takenFrom(places: ReadonlyMap<string, number[]>, text: string, fits: (at: number) => boolean) {
  const all = places.get(text) ?? []
  const place = all.findIndex(fits)
  return place < 0 ? undefined : all.splice(place, 1)[0]
}
function wholes(pieces: Pieces): Placed[] {
  const runs: Piece[][] = []
  for (const piece of pieces) {
    if (piece.gap === '') runs.at(-1)?.push(piece)
    else runs.push([piece])
  }
  const joined = (of: Pieces) => of.map(({ text }) => text).join('')
  return runs.map((of) => ({ gap: of[0]?.gap ?? null, text: joined(of), part: 0, zone: 0, first: false, of }))
}
function split(all: readonly Placed[]): Pieces {
  let part = 0
  return all.flatMap(({ gap, first, shared, part: spot, of }) => {
    part += Number(first)
    return of.map((one, at) => ({ ...one, gap: at ? one.gap : gap, part, spot, shared }))
  })
}
function settled(level: Level, texts: Three): Three {
  const all = texts.map(({ pieces }) => wholes(pieces)) as [Placed[], Placed[], Placed[]]
  const [whole, known] = [textsOf(all[0]), textsOf(all[0].flatMap(({ of }) => of))]
  const both = metIn(all, [
    inAll,
    (three) => inBoth(three, ({ text }) => whole.has(text)),
    (three) => inBoth(three, wordy),
  ])
  const [was, one, other] = (['from', 'at', 'to'] as const).map((side, text) => {
    const firsts = new Map(both.map((met) => [met[side], met.from !== undefined]))
    let [part, zone] = [0, 0]
    return (all[text] ?? []).map((piece, at) => {
      const first = !!firsts.get(at)
      part += Number(first)
      zone += Number(first || (firsts.has(at) && whole.has(piece.text)))
      return { ...piece, first, part, zone }
    })
  }) as [Placed[], Placed[], Placed[]]
  const pieces: Placed[][] = [[], ...was.map((piece) => [piece])]
  const moved = placesOf(was, (piece, at) => wordy(piece, at) && !was[at]?.first)
  const movedFrom = ({ text, part }: Placed) => takenFrom(moved, text, (at) => level.rows || was[at]?.part === part)
  const leave = (from = -1) => {
    const at = pieces[from + 1]
    if (at?.length && at[0] === was[from]) at.shift()
  }
  const within = ({ text, of }: Placed) => !whole.has(text) && of.some((word) => known.has(word.text))
  const fresh = both.flatMap(({ at, to, from }) => {
    const [mine, theirs] = [one[at], other[to]]
    return from === undefined && mine && theirs && !within(mine) ? [{ at, to, mine, theirs }] : []
  })
  const [here, there] = [one, other].map((side) => {
    const held = new Map(fresh.length ? heldBy(level, was, side).map(([from, at]) => [at, from]) : [])
    let after = 0
    return side.map((_, at) => ({ held: held.get(at), after: (after = (held.get(at) ?? after - 1) + 1) }))
  })
  for (const { at, to, mine, theirs } of fresh) {
    const [left, right] = [here?.[at], there?.[to]]
    leave(movedFrom(mine) ?? (left?.held === right?.held ? left?.held : undefined))
    mine.first = theirs.first = true
    const of = mine.of.map((word) => ({ ...word, row: -1 }))
    pieces[Math.max(left?.after ?? 0, right?.after ?? 0)]?.push({ ...mine, gap: null, of })
  }
  const fresher = (side: 'at' | 'to'): Takes => {
    const met = new Set(both.map((each) => each[side]))
    return (piece, at) => wordy(piece, at) && !met.has(at) && !whole.has(piece.text)
  }
  const [free, loose] = [placesOf(one, fresher('at')), fresher('to')]
  const rest = other.filter((piece, to) => {
    const twin = loose(piece, to) && one[takenFrom(free, piece.text, (at) => one[at]?.zone === piece.zone) ?? -1]
    if (twin) twin.shared = true
    return !twin
  })
  const [base, newer, older] = texts
  return [
    { ...base, pieces: split(pieces.flat()) },
    { ...newer, pieces: split(one) },
    { ...older, pieces: split(rest) },
  ]
}
function merged(level: Level, base: string, local: string, remote: string, doubt: Doubt): string {
  const split = [base, local, remote].map(level.split)
  const [old = [], newer = [], older = []] = split
  if (level.rows && holds(old, newer, older)) return local
  if (level.rows && holds(old, older, newer)) return remote
  const all = split.map(read) as Three
  const texts = settled(level, all)
  const [was, mineRead, theirsRead] = level.rows ? evened(texts) : texts
  const [one, other] = [sideOf(was.pieces, level, mineRead), sideOf(was.pieces, level, theirsRead)]
  movedOnce(was.pieces, one, other, level.rows)
  let [first, last, blank] = ['', '', '']
  const passages: Passage[] = []
  let [said, begun]: [Piece[], readonly number[]] = [[], [0, 0, 0]]
  const close = (rows: readonly number[], border?: Piece) => {
    const of = all.map(({ pieces }, side) => wholes(pieces.slice(begun[side], rows[side])))
    passages.push({ of: of as Pieces[] as [Pieces, Pieces, Pieces], said, border })
    ;[said, begun] = [[], rows.map((row) => row + 1)]
  }
  let from: (Piece | undefined)[] = []
  const more = (old: string | null, now?: string | null) =>
    level.rows && now ? now.slice(old?.length ?? Infinity) : ''
  const say = (piece: Piece, hard: string | null = null, beside = piece) => {
    const gap = inLine(piece.gap) && !from.includes(piece.line) ? hard : piece.gap
    const text = inLine(gap) ? without(piece.open ?? '', piece.text) : piece.text
    if (!level.rows && leadsOff(text) && leadsOff(last)) return
    said.push({ gap, text })
    ;[last, from] = [text, [piece.line, beside.line]]
  }
  let [mine, theirs]: [Added[], Added[]] = [[], []]
  let [here, there] = [0, 0]
  for (let at = 0; at <= was.pieces.length; at++) {
    for (let next = one.added[here]; next && next.after < at; next = one.added[++here]) mine.push(next)
    for (let next = other.added[there]; next && next.after < at; next = other.added[++there]) theirs.push(next)
    const [piece, left, right] = [was.pieces[at], one.held.get(at), other.held.get(at)]
    if (piece && !(left && right)) {
      const edited = left ?? right
      const text = edited && edited.text !== piece.text && level.both(piece.text, edited.text, '', doubt)
      if (text) (left ? mine : theirs).push({ ...edited, open: '', text, after: at - 1, before: at + 1, sticks: 0 })
      else blank += more(piece.gap, edited?.gap)
      continue
    }
    for (const one of together(mine, theirs, level.same)) say(one)
    mine = []
    theirs = []
    if (!piece || !left || !right) break
    const { text } = piece
    const now = chosen(piece.gap, left.gap, right.gap)
    const gap = blank ? (now ?? '') + blank : now
    if (!last) first = more(piece.gap, gap)
    blank = ''
    const same = left.text === text || left.text === right.text
    const both = same ? right.text : right.text === text ? left.text : level.both(text, left.text, right.text, doubt)
    const [soft, beside] = inLine(left.gap) && (left.open ?? '') >= (right.open ?? '') ? [left, right] : [right, left]
    say({ ...soft, gap, text: both }, piece.gap, beside)
    const three = [piece, left, right]
    const rows = three.map(({ row = -1 }) => row)
    const kept = (one: Piece) => one.text === text || (level.rows && akin(text, one.text) > 0)
    if (!three.every((one) => kept(one) && (one.line ?? one).text === one.text)) continue
    if (rows.every((row, side) => row >= (begun[side] ?? 0))) close(rows, said.pop())
  }
  close(all.map(({ pieces }) => pieces.length))
  let [out, tail, before] = ['', '', '']
  for (const { gap, text } of nothingLost(level.units, passages, doubt)) {
    const between = out && level.between(tail, { gap, text })
    out += between + text
    ;[tail, before] = [(between ? '' : before) + text, text]
  }
  const around = (which: 'lead' | 'tail') =>
    chosen(
      was[which],
      ...([one, other].map((side) => (side.pieces.length ? side[which] : null)) as [string, string]),
    ) ?? ''
  return out || !was.pieces.length ? around('lead') + first + out + around('tail') : ''
}
const leadsOff = (text: string) => /^(?:\]\(|\[\[|<.)/.test(text)
const LINK =
  /\[[^[\]\n]*\]\((?:[^\s()]|\([^\s()]*\))*(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)|\[\[[^[\]\n]*\]\]|<[a-zA-Z][^\s<>]*:[^\s<>]*>/g
const brokenLinks = (text: string) => text.replace(LINK, '').match(/\]\(|\[\[|\]\]|<[a-zA-Z]+:/g)?.length ?? 0
function inWords(base: string, one: string, other: string, doubt: Doubt): string {
  const text = merged(words, base, one, other, doubt)
  return brokenLinks(text) > Math.max(brokenLinks(one), brokenLinks(other)) ? one : text
}
const writtenIn = (text: string) => tokens(text).filter((word) => lettersIn(word) && !leadsOff(word))
const unticked = (text: string) => text.trimEnd().replace(/\[[xX]\]$/, '[ ]')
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
    return pairs.length === Math.min(one.length, other.length) ? pairs : []
  },
  rows: false,
  units: writtenIn,
  both: (_, one) => one,
  between(left, { gap, text }) {
    if (gap) return gap
    const joins = (tokens(left + text).at(-1) ?? '').length > text.length
    return gap === null || joins ? ' ' : ''
  },
}
function heldIn(some: string, other: string): boolean {
  const these = some.trim()
  const from = other.length - other.trimStart().length
  const to = other.trimEnd().length
  let end = 0
  const cuts = new Set([0, ...tokens(other).map((token) => (end += token.length))])
  for (let at = other.indexOf(these); at !== -1; at = other.indexOf(these, at + 1)) {
    if (!cuts.has(at) || !cuts.has(at + these.length)) continue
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
      const beside = Array.from({ length: even ? to - at : 0 }, (_, one) => [at + one, there + one] as const)
      const wordy = (piece?: Piece) => tokens(piece?.text ?? '').some(lettersIn)
      const out = beside.filter(([one, two]) => wordy(base[one]) === wordy(side[two]))
      if (to < base.length && until < side.length) out.push([to, until])
      ;[at, there] = [to + 1, until + 1]
      return out
    })
  },
  same: (one, other) => paired(one, other, (mine, theirs) => Number(heldIn(mine, theirs) || heldIn(theirs, mine))),
  rows: true,
  units(text, known) {
    const words = writtenIn(text.replace(/(?<=^|\s)(?:\[[ xX]\]|\d+[.)])(?=\s|$)/g, ''))
    if (!words.length) return [unticked(text)]
    return known ? [...words, unticked(text.slice(0, marksIn(text)))] : words
  },
  both(base, one, other, doubt) {
    const was = new Set(tokens(base).filter(lettersIn))
    const wrote = (side: string) => {
      const now = tokens(side).filter(lettersIn)
      return was.size > 0 && now.length > 0 && !now.some((token) => was.has(token))
    }
    const apart = wrote(one) && wrote(other) && !heldIn(one, other) && !heldIn(other, one)
    if (apart) return `${one}\n${other}`
    const past = (side: string) => side.slice(marksIn(side))
    const text = inWords(past(base), past(one), past(other), doubt)
    const [old = [], mine = [], theirs = []] = [base, one, other || one].map(openingOf)
    const opening = old.map((mark, at) => chosen(mark, mine[at] ?? '', theirs[at] ?? ''))
    if (text || other) return opening.join('') + text
    return old[1] ? '' : mine.slice(1).join('')
  },
  between: (_, { gap }) => gap ?? '\n',
}
export function mergedOn(base: string, local: string, remote: string, doubt: Doubt = () => undefined): string {
  if (local === base || local === remote) return remote
  if (remote === base) return local
  const { text, ends } = metMatter(base, remote, local) ?? { text: '', ends: { base: 0, older: 0, newer: 0 } }
  const body = [base.slice(ends.base), local.slice(ends.newer), remote.slice(ends.older)] as const
  const [was, one, other] = withTables(...body, (...cells) => inWords(...cells, doubt))
  if (one === was || other === was) return text + (one === was ? other : one)
  return text + merged(lines, was, one, other, doubt)
}
