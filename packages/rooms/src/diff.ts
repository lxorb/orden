import { oneEdit, type TextEdit as Edit } from '@orden/markdown/edits'

const LOOSE = String.raw`[\u200d\p{M}\p{Emoji_Modifier}\u200c\u0e33\u0eb3\uff9e\uff9f\u{e0020}-\u{e007f}]`
const SPACED = String.raw`(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}\p{M}_]`
const LETTER = `${SPACED}${LOOSE}*`
const SCHEME = String.raw`[a-zA-Z][a-zA-Z\d+.\-]{0,31}://`
const PARTS = String.raw`[*~\x60[\]()|$=<>\p{Extended_Pictographic}\p{RI}\u3000-\u303f\uff00-\uffef]|[,;](?!(?<=\d.)\d)|:${SCHEME}`
const JOINS = String.raw`(?!${PARTS})[\p{P}\p{S}]`
const WORD = `${LETTER}(?:(?:${JOINS})?${LETTER})*`
const IN_ADDRESS = String.raw`[^\s<>()[\]|"\x60\u3000-\u303f\uff00-\uffef]`
const ENDS_ADDRESS = String.raw`(?![*~_.,;:!?'])${IN_ADDRESS}`
const ADDRESS = String.raw`${SCHEME}(?:${IN_ADDRESS}|\(${IN_ADDRESS}*\))*(?:${ENDS_ADDRESS}|\(${IN_ADDRESS}*\))`
const TARGET = String.raw`(?:\]\((?:[^\s()]|\([^\s()]*\))*|\[\[[^[\]|\n]*(?=\]\]|\|)|<[a-zA-Z][a-zA-Z\d+.\-]{0,31}:[^\s<>]*(?=>))${LOOSE}*`
const ONE = String.raw`(?:\p{RI}{2}|[^])(?:${LOOSE}*\u200d\p{Extended_Pictographic})*${LOOSE}*`
const TOKENS = new RegExp(String.raw`${TARGET}|${ADDRESS}|${WORD}|(?:\r?\n|[^\S\r\n]+)${LOOSE}*|${ONE}`, 'gu')
export function tokens(text: string): string[] {
  return text.match(TOKENS) ?? []
}
const cuts = (text: string, at: number) => /[ \t\n]/.test(text.charAt(at)) && /\S/.test(text.charAt(at - 1))
function nameOpen(text: string, at: number): number {
  const open = text.lastIndexOf('[[', at)
  return open < 0 || /[[\]|\n]/.test(text.slice(open + 2, at)) ? -1 : open
}
function cutBefore(text: string, at: number): number {
  for (let place = at; place > 0; place--) {
    if (!cuts(text, place)) continue
    const open = nameOpen(text, place)
    if (open < 0) return place
    place = open + 1
  }
  return 0
}
function cutAfter(text: string, other: string, at: number): number {
  const more = other.length - text.length
  for (let place = at; place < text.length; place++) {
    if (!cuts(text, place)) continue
    if (nameOpen(text, place) < 0 && nameOpen(other, place + more) < 0) return place
    const close = text.slice(place).search(/[[\]|\n]/)
    if (close < 0) break
    place += close
  }
  return text.length
}
const MOST_STEPS = 3_000_000
const MOST_BY_WORDS = 200_000
export type Pair = readonly [number, number]
interface Search {
  most: number
  cut: boolean
}
function middleOf(old: Int32Array, now: Int32Array, steps: number): { split: Pair; met: boolean } {
  const [n, m] = [old.length, now.length]
  const most = Math.min(n + m, Math.ceil(steps / (n + m)))
  const zero = most + 1
  const [front, back] = [new Int32Array(2 * zero + 1).fill(-1), new Int32Array(2 * zero + 1).fill(-1)]
  front[zero + 1] = back[zero + 1] = 0
  let furthest: Pair = [0, 0]
  for (let depth = 0; depth <= most; depth++) {
    for (const mine of [front, back]) {
      const theirs = mine === front ? back : front
      for (let k = -depth; k <= depth; k += 2) {
        const [down, right] = [mine[zero + k + 1] ?? -1, (mine[zero + k - 1] ?? -1) + 1]
        let at = k === -depth || (k !== depth && right <= down) ? down : right
        let other = at - k
        while (
          at < n &&
          other < m &&
          (mine === front ? old[at] === now[other] : old[n - 1 - at] === now[m - 1 - other])
        ) {
          at++
          other++
        }
        mine[zero + k] = at
        if (at > n || other > m) continue
        if (at + (theirs[zero + n - m - k] ?? -1) >= n) {
          return { split: mine === front ? [at, other] : [n - at, m - other], met: true }
        }
        if (mine === front && at + other > furthest[0] + furthest[1]) furthest = [at, other]
      }
    }
  }
  return { split: furthest, met: false }
}
function heldIn(list: Int32Array, others: Int32Array): number[] {
  const there = new Set(others)
  return [...list.keys()].filter((at) => there.has(list[at] ?? -1))
}
function matches(old: Int32Array, now: Int32Array, { most, cut }: Search): Pair[] {
  const out: Pair[] = []
  const boxes = [{ at: 0, to: old.length, other: 0, until: now.length }]
  for (let box = boxes.pop(); box; box = boxes.pop()) {
    let { at, to, other, until } = box
    while (at < to && other < until && old[at] === now[other]) out.push([at++, other++])
    while (at < to && other < until && old[to - 1] === now[until - 1]) {
      to--
      until--
    }
    if (to < box.to) boxes.push({ at: to, to: box.to, other: until, until: box.until })
    if (at === to || other === until) continue
    const [mine, theirs] = [old.subarray(at, to), now.subarray(other, until)]
    const { split, met } = middleOf(mine, theirs, most)
    if (met || cut) {
      const [x, y] = [at + split[0], other + split[1]]
      boxes.push({ at: x, to, other: y, until }, { at, to: x, other, until: y })
      continue
    }
    for (const [one, two] of heldMatches(mine, theirs, { most, cut: true })) out.push([at + one, other + two])
  }
  return out
}
function heldMatches(old: Int32Array, now: Int32Array, search: Search): Pair[] {
  const [here, there] = [heldIn(old, now), heldIn(now, old)]
  const left = Int32Array.from(here, (place) => old[place] ?? -1)
  const right = Int32Array.from(there, (place) => now[place] ?? -1)
  return matches(left, right, search).map(([one, two]) => [here[one] ?? 0, there[two] ?? 0])
}
interface Run {
  at: number
  other: number
  length: number
}
function runsOf(old: Int32Array, now: Int32Array): Run[] {
  const runs: Run[] = []
  for (const [at, other] of matches(old, now, { most: MOST_STEPS, cut: false })) {
    const last = runs.at(-1)
    if (last && at === last.at + last.length && other === last.other + last.length) last.length++
    else runs.push({ at, other, length: 1 })
  }
  const out: Run[] = []
  for (const run of runs) {
    out.push(run)
    for (let last = out.at(-2); last; last = out.at(-2)) {
      const [from, until] = [last.at + last.length, last.other + last.length]
      if (from < run.at && until < run.other) break
      const [list, start, end] = from < run.at ? [old, from, run.at] : [now, until, run.other]
      const alike = (one: number, two: number, length: number) =>
        length <= end - start && list.subarray(one, one + length).every((piece, i) => piece === list[two + i])
      if (alike(start - last.length, end - last.length, last.length)) {
        run.at -= last.length
        run.other -= last.length
        run.length += last.length
        out.splice(-2, 1)
      } else {
        if (alike(start, end, run.length)) last.length += out.pop()?.length ?? 0
        break
      }
    }
  }
  return out
}
export function coder(): (piece: string) => number {
  const codes = new Map<string, number>()
  return (piece) => {
    const code = codes.get(piece) ?? codes.size
    codes.set(piece, code)
    return code
  }
}
export function inCommon(old: Int32Array, now: Int32Array): Pair[] {
  return heldMatches(old, now, { most: MOST_STEPS, cut: false })
}
interface Put {
  readonly gap?: string | null
  readonly text: string
}
export function alike(one: readonly Put[], other: readonly Put[], sticks = false): readonly Pair[] {
  const coded = coder()
  const codes = (pieces: readonly Put[]) => Int32Array.from(pieces, ({ text }) => coded(text))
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
const LOOKED = 8
export function paired(
  one: readonly Put[],
  other: readonly Put[],
  fits: (one: string, other: string) => number,
): Pair[] {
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
export const lettersIn = (text: string) => (/[\p{L}\p{N}]/u.test(text) ? text.length : 0)
const lettersOf = (texts: readonly string[]) => texts.reduce((sum, text) => sum + lettersIn(text), 0)
export function akin(one: string, other: string): number {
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
  const [common, least] = [lettersOf(shared), Math.min(lettersOf(mine), lettersOf(theirs))]
  if (!least) return Number(shared.length === Math.min(mine.length, theirs.length))
  return common < least / 2 ? 0 : common
}
function compared(old: readonly string[], now: readonly string[], offset: number): Edit[] {
  const coded = coder()
  const out: Edit[] = []
  let [from, until, place] = [0, 0, offset]
  const end = { at: old.length, other: now.length, length: 0 }
  for (const { at, other, length } of [...runsOf(Int32Array.from(old, coded), Int32Array.from(now, coded)), end]) {
    const to = place + old.slice(from, at).join('').length
    if (at > from || other > until) out.push({ from: place, to, insert: now.slice(until, other).join('') })
    from = at + length
    until = other + length
    place = to + old.slice(at, from).join('').length
  }
  return out
}
export function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}
let memo: Map<string, Map<string, readonly Edit[]>> | null = null
export function remembering<T>(run: () => T): T {
  if (memo) return run()
  memo = new Map()
  try {
    return run()
  } finally {
    memo = null
  }
}
export function edits(old: string, now: string): readonly Edit[] {
  if (!memo) return diffed(old, now)
  const from = memo.get(old) ?? new Map<string, readonly Edit[]>()
  memo.set(old, from)
  const known = from.get(now) ?? diffed(old, now)
  from.set(now, known)
  return known
}
const rewrites = ({ from, to, insert }: Edit) => to > from && insert !== ''
function byLines(
  old: string,
  { from, to, insert }: Edit,
  pairs: (one: readonly Put[], other: readonly Put[]) => readonly Pair[],
): Edit[] {
  const [gone, come] = [old.slice(from, to), insert].map((text) => linesOf(text).map((line) => ({ text: line }))) as [
    Put[],
    Put[],
  ]
  const out: Edit[] = []
  let [at, there, place] = [0, 0, from]
  const upTo = (last: number, end: number) => {
    const [was, words] = [gone.slice(at, last), come.slice(there, end)].map((list) =>
      list.map(({ text }) => text).join(''),
    ) as [string, string]
    if (was !== words) out.push({ from: place, to: place + was.length, insert: words })
    ;[at, there, place] = [last, end, place + was.length]
  }
  for (const [last, end] of pairs(gone, come)) {
    upTo(last, end)
    upTo(last + 1, end + 1)
  }
  upTo(gone.length, come.length)
  return out
}
function byWords(old: string, { from, to, insert }: Edit): Edit[] {
  const was = old.slice(from, to)
  const middle = oneEdit(was, insert)
  if (!middle) return []
  const more = insert.length - was.length
  const [start, end] = [cutBefore(was, middle.from - 1), cutAfter(was, insert, middle.to + 1)]
  const beside = end - start + Math.max(more, 0) + 1
  const [first, last] = [cutBefore(was, start - beside), cutAfter(was, insert, end + beside)]
  return compared(tokens(was.slice(first, last)), tokens(insert.slice(first, last + more)), from + first)
}
const TICK = /^[ xX]$/
const wordsDeleted = (old: string, list: readonly Edit[]) =>
  list.reduce((sum, { from, to }) => sum + (TICK.test(old.slice(from, to)) ? 0 : to - from), 0)
function diffed(old: string, now: string): Edit[] {
  const middle = oneEdit(old, now)
  if (!middle) return []
  const from = middle.from === 0 ? 0 : old.lastIndexOf('\n', middle.from - 1) + 1
  const newline = old.indexOf('\n', middle.to)
  const to = newline === -1 ? old.length : newline + 1
  const groups = byLines(old, { from, to, insert: now.slice(from, now.length - old.length + to) }, alike)
  const size = groups.reduce((sum, group) => {
    const written = oneEdit(old.slice(group.from, group.to), group.insert)
    return sum + (written ? written.to - written.from + written.insert.length : 0)
  }, 0)
  if (size > MOST_BY_WORDS) return groups
  const out: Edit[] = []
  for (const group of groups) {
    const across = byWords(old, group)
    const rows = [old.slice(group.from, group.to), group.insert].some((text) => text.slice(0, -1).includes('\n'))
    const lines = rows ? byLines(old, group, (one, other) => paired(one, other, akin)) : []
    const within = rows ? lines.flatMap((line) => byWords(old, line)) : across
    for (const edit of wordsDeleted(old, across) < wordsDeleted(old, within) ? across : within) {
      const last = out.at(-1)
      const kept = last && rewrites(last) && rewrites(edit) ? old.slice(last.to, edit.from) : null
      if (last?.from === edit.to) last.insert += edit.insert
      else if (last && kept !== null && !kept.trim() && !kept.includes('\n')) {
        last.insert += kept + edit.insert
        last.to = edit.to
      } else out.push(edit)
    }
  }
  return out
}
export function wordEdits(old: string, now: string): readonly Edit[] {
  return byWords(old, { from: 0, to: old.length, insert: now })
}
