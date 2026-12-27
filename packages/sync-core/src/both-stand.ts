import { lettersIn } from '@orden/rooms/diff'

export interface Piece {
  gap: string | null
  text: string
  open?: string
  line?: Piece
  part?: number
  spot?: number
  shared?: boolean | undefined
  row?: number
}
export type Pieces = readonly Piece[]
export type Texts = readonly [base: Pieces, one: Pieces, other: Pieces]
export type Units = (text: string, known?: boolean) => readonly string[]
export interface Passage {
  of: Texts
  said: Pieces
  border?: Piece | undefined
  both?: boolean
}
type Counts = Map<string, number>
export const often = (counts: Counts | undefined, one: string) => counts?.get(one) ?? 0
export function tally(list: readonly string[]): Counts {
  const out: Counts = new Map()
  for (const one of list) out.set(one, often(out, one) + 1)
  return out
}
const tallied = (pieces: Pieces) => tally(pieces.map(({ text }) => text))
const unitsIn = (units: Units, pieces: Pieces, known = false) => tally(pieces.flatMap(({ text }) => units(text, known)))
function less(pieces: Pieces, gone: (text: string) => number): Pieces {
  const met: Counts = new Map()
  return pieces.filter(({ text }) => {
    met.set(text, often(met, text) + 1)
    return often(met, text) > gone(text)
  })
}
function unerased([base, one, other]: Texts): Texts {
  const [was, mine, theirs] = [base, one, other].map(tallied)
  const gone = (by?: Counts, from?: Counts) => (text: string) =>
    Math.max(0, Math.min(often(from, text), often(was, text) - often(by, text)))
  const [here, there] = [gone(theirs, mine), gone(mine, theirs)]
  return [less(base, (text) => here(text) + there(text)), less(one, here), less(other, there)]
}
function apart(one: Pieces, other: Pieces) {
  const most = Math.min(one.length, other.length)
  const marks = (piece?: Piece) => !!piece && !lettersIn(piece.text)
  let [top, end] = [0, 0]
  while (top < most && one[top]?.text === other[top]?.text) top++
  while (end < most - top && one.at(-1 - end)?.text === other.at(-1 - end)?.text) end++
  while (top + end < most && top && marks(one[top - 1])) top--
  while (top + end < most && end && marks(one.at(-end))) end--
  const between = (pieces: Pieces) => pieces.slice(top, pieces.length - end)
  return { top: one.slice(0, top), mine: between(one), theirs: between(other), end: one.slice(one.length - end) }
}
function placed(pieces: Pieces, border: (text: string) => boolean) {
  let place = 0
  return pieces.map(({ text }) => {
    const at = `${String(place)} `
    place += Number(border(text))
    return { at, text }
  })
}
function dueIn(units: Units, of: Texts): (unit: string) => number {
  const [base, one, other] = unerased(of)
  const { top, mine, theirs, end } = apart(one, other)
  const [was, here, there] = [tallied(base), tallied(mine), tallied(theirs)]
  const border = (text: string) => here.has(text) && there.has(text) && (!lettersIn(text) || was.has(text))
  const [left, right] = [placed(mine, border), placed(theirs, border)]
  const written = new Set(right.map(({ at, text }) => at + text))
  const twins = left.some(({ at, text }) => lettersIn(text) && !was.has(text) && written.has(at + text))
  const [these, those] = [left, right].map((list) =>
    tally(list.flatMap(({ at, text }) => units(text).map((unit) => at + unit))),
  )
  const met: Counts = new Map()
  for (const [key, count] of these ?? []) {
    const unit = key.slice(key.indexOf(' ') + 1)
    if (twins || lettersIn(unit)) met.set(unit, often(met, unit) + Math.min(count, often(those, key)))
  }
  const same = tallied([...top, ...end])
  const rest = less(base, (text) => often(same, text))
  const [old, both] = [unitsIn(units, rest, true), unitsIn(units, [...top, ...end])]
  const all = unitsIn(units, [...mine, ...theirs])
  const gone = (unit: string) => Math.max(often(old, unit) - often(both, unit), often(met, unit))
  return (unit) => often(both, unit) + Math.max(0, often(all, unit) - gone(unit))
}
function shortIn(units: Units, passages: readonly Passage[]): Passage[] {
  const over: Counts = new Map()
  const short = passages.map(({ of, said }) => {
    const counts = [...of, said].map((pieces) => unitsIn(units, pieces))
    const [base, one, other, now] = counts
    const due = dueIn(units, of)
    return [...new Set(counts.flatMap((list) => [...list.keys()]))].filter((unit) => {
      const moved = Math.max(0, often(base, unit) - Math.max(often(one, unit), often(other, unit)))
      const more = often(now, unit) - due(unit)
      over.set(unit, often(over, unit) + more + moved)
      return more < 0
    })
  })
  return passages.filter(({ both }, at) => !both && short[at]?.some((unit) => often(over, unit) < 0))
}
function bothStand([, one, other]: Texts): Pieces {
  const words = (pieces: Pieces) => pieces.map(({ text }) => text).join('\n')
  const { top, mine, theirs, end } = words(one) < words(other) ? apart(one, other) : apart(other, one)
  return [...top, ...mine, ...theirs, ...end]
}
export function nothingLost(units: Units, passages: readonly Passage[], doubt: () => void): Pieces {
  for (let short = shortIn(units, passages); short.length; short = shortIn(units, passages)) {
    doubt()
    for (const passage of short) Object.assign(passage, { said: bothStand(unerased(passage.of)), both: true })
  }
  return passages.flatMap(({ said, border }) => (border ? [...said, border] : said))
}
export function holds(base: readonly string[], one: readonly string[], other: readonly string[]): boolean {
  const [was, mine, theirs] = [base, one, other].map(tally)
  let at = 0
  const added = (side?: Counts) => base.every((text) => often(side, text) >= often(was, text))
  return added(mine) && added(theirs) && other.every((text) => (at = one.indexOf(text, at) + 1) > 0)
}
