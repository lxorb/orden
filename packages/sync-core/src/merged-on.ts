import { coder, inCommon, linesOf } from './diff'
import { HELD_WHOLE, mergedApart } from './merge3'
import { spaced } from './words'

interface Piece {
  gap: string | null
  text: string
  code: number
  also?: number
}
type Pieces = readonly Piece[]
type Places = ReadonlyMap<number, number>
interface Read {
  lead: string
  pieces: Pieces
  tail: string
}
interface Part {
  added: Piece[]
  gap: string | null
}
interface Counts {
  was: Int32Array
  one: Int32Array
  other: Int32Array
}
interface Spot {
  gone: Pieces
  alone: boolean
  one: Pieces
  other: Pieces
  known: (piece: Piece) => boolean
}
type Settle = (spot: Spot) => Pieces | null
type Merge = (base: string, local: string, remote: string) => string | null
function read(list: readonly string[], coded: (piece: string) => number): Read {
  const pieces: Piece[] = []
  let [lead, gap, end] = ['', '', '']
  for (const piece of list) {
    if (piece.trim()) {
      end = piece.endsWith('\n') ? '\n' : ''
      if (!pieces.length) lead = gap
      const said = piece.slice(0, piece.length - end.length)
      pieces.push({ gap: pieces.length ? gap : null, text: said, code: coded(said) })
      gap = ''
    } else gap += piece
  }
  return { lead, pieces, tail: end + gap }
}
function alike(one: Pieces, other: Pieces) {
  const codes = (pieces: Pieces) => Int32Array.from(pieces, ({ code }) => code)
  return inCommon(codes(one), codes(other))
}
function chosen(was: string | null, one: string | null, other: string | null): string | null {
  if (one === null || other === null) return one ?? other
  return one === was || (other !== was && other.length > one.length) ? other : one
}
function partsOf(base: Pieces, side: Pieces, own: Places, others: Places): Part[] | null {
  const places = new Map([...own].map(([at, here]) => [here, at]))
  let part: Part = { added: [], gap: null }
  const parts = [part]
  for (const [here, piece] of side.entries()) {
    const at = places.get(here)
    if (at === undefined) part.added.push(piece)
    else if (others.has(at)) {
      part.gap = piece.gap
      parts.push((part = { added: [], gap: null }))
    } else if (piece.gap !== base[at]?.gap) return null
  }
  return parts
}
function united(one: Pieces, other: Pieces, free: (piece: Piece) => boolean): Pieces | null {
  if (!one.length && !other.length) return one
  const pairs = alike(one, other)
  if (!pairs) return null
  const out: Piece[] = []
  let [from, until] = [0, 0]
  for (const [here, there] of [...pairs, [one.length, other.length] as const]) {
    const [mine, theirs] = [one.slice(from, here), other.slice(until, there)]
    if (mine.length && theirs.length) return null
    const added = [...mine, ...theirs]
    if (!added.every(free)) return null
    out.push(...added)
    const [piece, same] = [one[here], other[there]]
    if (piece && same) out.push({ ...piece, gap: chosen('', piece.gap, same.gap) })
    from = here + 1
    until = there + 1
  }
  return out
}
function placed(was: Piece, one: string | null, other: string | null): Piece | null {
  const only = one === null ? other : other === null ? one : null
  if (was.gap !== null && only !== null && only !== was.gap) return null
  return { ...was, gap: chosen(was.gap, one, other) }
}
const lineBy: Settle = ({ gone, alone, one, other, known }) => {
  const all = united(one, other, gone.length ? known : () => true)
  const [was, mine, theirs] = [gone[0], one[0], other[0]]
  if (all || !alone || !was || !mine || !theirs || one.length + other.length > 2) return all
  const text = byWords(was.text, mine.text, theirs.text)
  const piece = placed(was, mine.gap, theirs.gap)
  return text === null || !piece ? null : [{ gap: piece.gap, text, code: mine.code, also: theirs.code }]
}
const wordBy: Settle = ({ gone, one, other, known }) => {
  const both = united(one, other, (piece) => !known(piece))
  if (!both) return null
  const letters = (pieces: Pieces) => pieces.reduce((sum, { text }) => sum + text.length, 0)
  const held = letters(one) + letters(other) - letters(both) >= HELD_WHOLE
  const most = (gone.length ? Math.min : Math.max)(one.length, other.length)
  return held || both.length === most ? both : null
}
function joined(base: Pieces, one: Pieces, other: Pieces, counts: Counts, settle: Settle): Pieces | null {
  const near = alike(base, one)
  const far = near && alike(base, other)
  if (!far) return null
  const [own, others] = [new Map(near), new Map(far)]
  const [mine, theirs] = [partsOf(base, one, own, others), partsOf(base, other, others, own)]
  if (!mine || !theirs) return null
  const known = ({ code }: Piece) => (counts.was[code] ?? 0) > 0
  const left = ({ code }: Piece) => (counts.one[code] ?? 0) + (counts.other[code] ?? 0) > 0
  const out: Piece[] = []
  let [part, from] = [0, 0]
  let gone: Piece[] = []
  for (let at = 0; at <= base.length; at++) {
    const was = base[at]
    if (was && !(own.has(at) && others.has(at))) {
      if (!own.has(at) && !others.has(at) && !left(was)) gone.push(was)
      continue
    }
    const [here, there] = [mine[part], theirs[part]]
    if (!here || !there) return null
    const both = settle({ gone, alone: at - from === 1, one: here.added, other: there.added, known })
    if (!both) return null
    out.push(...both)
    if (was) {
      const piece = placed(was, here.gap, there.gap)
      if (!piece) return null
      out.push(piece)
    }
    part++
    from = at + 1
    gone = []
  }
  return out
}
function keepsCount({ was, one, other }: Counts, now: Int32Array): boolean {
  return was.every((before, code) => {
    const [mine, theirs] = [one[code] ?? 0, other[code] ?? 0]
    if (!mine && !theirs) return true
    const [least, most] = mine < theirs ? [mine, theirs] : [theirs, mine]
    if (before > 1 && least < before) return false
    return now[code] === Math.min(most, Math.max(least, mine + theirs - before))
  })
}
function by(split: (text: string) => readonly string[], end: string, settle: Settle): Merge {
  return (base, local, remote) => {
    const coded = coder()
    const [was, mine, theirs] = [read(split(base), coded), read(split(local), coded), read(split(remote), coded)]
    for (const { lead, pieces, tail } of [mine, theirs]) {
      if (!pieces.length || lead !== was.lead || (tail.length > 1 && tail !== was.tail)) return null
    }
    const most = was.pieces.length + mine.pieces.length + theirs.pieces.length
    const countsOf = (pieces: Pieces) => {
      const counts = new Int32Array(most)
      for (const { code, also } of pieces) {
        counts[code] = (counts[code] ?? 0) + 1
        if (also !== undefined) counts[also] = (counts[also] ?? 0) + 1
      }
      return counts
    }
    const counts = { was: countsOf(was.pieces), one: countsOf(mine.pieces), other: countsOf(theirs.pieces) }
    const pieces = joined(was.pieces, mine.pieces, theirs.pieces, counts, settle)
    if (!pieces?.length || !keepsCount(counts, countsOf(pieces))) return null
    const said = pieces.map(({ gap, text }, at) => (at ? (gap ?? '') : '') + text).join(end)
    const again = read(split(said), coded).pieces
    if (again.length !== pieces.length || !again.every(({ text }, at) => text === pieces[at]?.text)) return null
    return `${was.lead}${said}${chosen(was.tail, mine.tail, theirs.tail) ?? ''}`
  }
}
const byWords = by(spaced, '', wordBy)
const byLines = by(linesOf, '\n', lineBy)
export function mergedOn(base: string, local: string, remote: string): string {
  return byLines(base, local, remote) ?? mergedApart(base, local, remote)
}
