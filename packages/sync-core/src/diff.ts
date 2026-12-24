import { sharedEnd, sharedStart } from '@orden/markdown/edits'
import { fold } from '@orden/rooms/fold'
import {
  DIFF_DELETE,
  DIFF_EQUAL,
  DIFF_INSERT,
  diffCleanupEfficiency,
  diffCleanupMerge,
  diffCleanupSemantic,
  diffMain,
  type Diff,
} from 'diff-match-patch-es'
import type { Edit, Span } from './merge3'
import { charAt, charBefore, isWordChar, tokens, wordEnd, wordStart } from './words'

const MOST_DIFFED = 5_000
const MOST_STEPS = { cut: 30_000_000, held: 30_000_000, stop: 12_000_000 }
const UNCLOCKED = { diffTimeout: 0 }
interface Room {
  characters: number
}
function leads(text: string, at: number): boolean {
  const code = text.charCodeAt(at)
  return code >= 0xd800 && code <= 0xdbff
}
function characters(old: string, now: string, room: Room): Diff[] {
  const middle = fold(old, now)
  if (!middle) return old ? [[DIFF_EQUAL, old]] : []
  const before = old.slice(middle.from, middle.to)
  const out: Diff[] = []
  if (middle.from) out.push([DIFF_EQUAL, old.slice(0, middle.from)])
  if (before.length > MOST_DIFFED || middle.insert.length > MOST_DIFFED) {
    if (before) out.push([DIFF_DELETE, before])
    if (middle.insert) out.push([DIFF_INSERT, middle.insert])
  } else if (before.length * middle.insert.length <= room.characters) {
    room.characters -= before.length * middle.insert.length
    out.push(...diffMain(before, middle.insert, UNCLOCKED, false))
  } else {
    out.push(...compared(before.match(/\s+|\S+/g) ?? [], middle.insert.match(/\s+|\S+/g) ?? []))
  }
  if (middle.to < old.length) out.push([DIFF_EQUAL, old.slice(middle.to)])
  return out
}
export type Pair = readonly [number, number]
type Unmet = keyof typeof MOST_STEPS
function middleOf(old: Int32Array, now: Int32Array, unmet: Unmet): { split: Pair; met: boolean } {
  const [n, m] = [old.length, now.length]
  const most = Math.min(n + m, Math.ceil(MOST_STEPS[unmet] / (n + m)))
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
interface Matches {
  pairs: Pair[]
  whole: boolean
}
function matches(old: Int32Array, now: Int32Array, unmet: Unmet): Matches {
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
    const { split, met } = middleOf(mine, theirs, unmet)
    if (met || unmet === 'cut') {
      const [x, y] = [at + split[0], other + split[1]]
      boxes.push({ at: x, to, other: y, until }, { at, to: x, other, until: y })
      continue
    }
    if (unmet === 'stop') return { pairs: out, whole: false }
    for (const [one, two] of heldMatches(mine, theirs, 'cut').pairs) out.push([at + one, other + two])
  }
  return { pairs: out, whole: true }
}
function heldMatches(old: Int32Array, now: Int32Array, unmet: Unmet): Matches {
  const [here, there] = [heldIn(old, now), heldIn(now, old)]
  const left = Int32Array.from(here, (place) => old[place] ?? -1)
  const right = Int32Array.from(there, (place) => now[place] ?? -1)
  const { pairs, whole } = matches(left, right, unmet)
  return { pairs: pairs.map(([one, two]) => [here[one] ?? 0, there[two] ?? 0]), whole }
}
interface Run {
  at: number
  other: number
  length: number
}
function runsOf(old: Int32Array, now: Int32Array): Run[] {
  const runs: Run[] = []
  for (const [at, other] of matches(old, now, 'held').pairs) {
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
export function inCommon(old: Int32Array, now: Int32Array): Pair[] | null {
  const { pairs, whole } = heldMatches(old, now, 'stop')
  return whole ? pairs : null
}
function compared(old: readonly string[], now: readonly string[]): Diff[] {
  const coded = coder()
  const out: Diff[] = []
  let [from, until] = [0, 0]
  const end = { at: old.length, other: now.length, length: 0 }
  for (const { at, other, length } of [...runsOf(Int32Array.from(old, coded), Int32Array.from(now, coded)), end]) {
    if (at > from) out.push([DIFF_DELETE, old.slice(from, at).join('')])
    if (other > until) out.push([DIFF_INSERT, now.slice(until, other).join('')])
    from = at + length
    until = other + length
    if (length) out.push([DIFF_EQUAL, old.slice(at, from).join('')])
  }
  return out
}
function tidied(old: string, now: string, room: Room): Diff[] {
  const middle = fold(old, now)
  if (!middle) return old ? [[DIFF_EQUAL, old]] : []
  const inner = characters(old.slice(middle.from, middle.to), middle.insert, room)
  diffCleanupMerge(inner)
  diffCleanupSemantic(inner)
  const out: Diff[] = []
  if (middle.from) out.push([DIFF_EQUAL, old.slice(0, middle.from)])
  out.push(...inner)
  if (middle.to < old.length) out.push([DIFF_EQUAL, old.slice(middle.to)])
  return out
}
export function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}
function alike(one: string, other: string, compare: (a: string, b: string) => number | null): number {
  const a = one.replace(/\r?\n$/, '')
  const b = other.replace(/\r?\n$/, '')
  if (!a.trim() || !b.trim()) return 0
  const shortest = Math.min(a.length, b.length)
  const total = a.length + b.length
  if (2 * shortest < total * ONE_LINE) return 0
  const front = sharedStart(a, b)
  const back = sharedEnd(a, b, front)
  const ends = (2 * (front + back)) / total
  if (ends >= ONE_LINE) return ends
  const common = compare(a.slice(front, a.length - back), b.slice(front, b.length - back))
  return common === null ? ends : (2 * (front + back + common)) / total
}
const MOST_COMPARED = 4_000
const MOST_LINE = 400
const ONE_LINE = 0.8
const MOST_PAIRED = 400
function paired(gone: string, come: string, room: Room): Diff[] {
  const before = linesOf(gone)
  const after = linesOf(come)
  const n = before.length
  const m = after.length
  if (!n || !m || (n === 1 && m === 1) || n * m > MOST_PAIRED) return tidied(gone, come, room)
  const plain = tidied(gone, come, room)
  if (plain.every(([operation, text]) => operation === DIFF_EQUAL || !text.trim())) return plain
  let budget = MOST_COMPARED
  const compare = (a: string, b: string): number | null => {
    if (a.length + b.length > Math.min(budget, MOST_LINE) || a.length * b.length > room.characters) return null
    budget -= a.length + b.length
    room.characters -= a.length * b.length
    return diffMain(a, b, UNCLOCKED, false).reduce(
      (sum, [operation, text]) => sum + (operation === DIFF_EQUAL ? text.length : 0),
      0,
    )
  }
  const scores = new Float64Array(n * m).fill(-1)
  const score = (i: number, j: number) => {
    const known = scores[i * m + j] ?? -1
    if (known >= 0) return known
    const how = alike(before[i] ?? '', after[j] ?? '', compare)
    const pair = how >= ONE_LINE ? how : 0
    scores[i * m + j] = pair
    return pair
  }
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    const row = best[i] as Float64Array
    const below = best[i + 1] as Float64Array
    for (let j = m - 1; j >= 0; j--) {
      const pair = score(i, j)
      row[j] = Math.max(below[j] ?? 0, row[j + 1] ?? 0, pair ? pair + (below[j + 1] ?? 0) : 0)
    }
  }
  const out: Diff[] = []
  let gap = { gone: '', come: '' }
  const close = () => {
    if (gap.gone && gap.come) out.push(...tidied(gap.gone, gap.come, room))
    else if (gap.gone) out.push([DIFF_DELETE, gap.gone])
    else if (gap.come) out.push([DIFF_INSERT, gap.come])
    gap = { gone: '', come: '' }
  }
  if (!(best[0]?.[0] ?? 0)) return plain
  let i = 0
  let j = 0
  while (i < n || j < m) {
    const here = best[i]?.[j] ?? 0
    const pair = i < n && j < m ? score(i, j) : 0
    if (pair && Math.abs(here - (pair + (best[i + 1]?.[j + 1] ?? 0))) < 1e-9) {
      close()
      out.push(...tidied(before[i] ?? '', after[j] ?? '', room))
      i++
      j++
    } else if (i < n && (j >= m || Math.abs(here - (best[i + 1]?.[j] ?? 0)) < 1e-9)) {
      gap.gone += before[i] ?? ''
      i++
    } else {
      gap.come += after[j] ?? ''
      j++
    }
  }
  close()
  return cost(plain) * 3 <= cost(out) * 2 ? plain : out
}
function cost(diffs: readonly Diff[]): number {
  return diffs.reduce((sum, [operation, text]) => sum + (operation === DIFF_EQUAL ? 0 : text.length), 0)
}
function lines(old: string, now: string, room: Room): Diff[] {
  const coarse = compared(linesOf(old), linesOf(now))
  diffCleanupSemantic(coarse)
  const out: Diff[] = []
  let gone = ''
  let come = ''
  const flush = () => {
    if (gone || come) out.push(...characters(gone, come, room))
    gone = ''
    come = ''
  }
  for (const [operation, text] of coarse) {
    if (operation === DIFF_DELETE) gone += text
    else if (operation === DIFF_INSERT) come += text
    else {
      flush()
      out.push([DIFF_EQUAL, text])
    }
  }
  flush()
  return out
}
function editsOf(diffs: readonly Diff[], offset: number): Edit[] {
  const out: Edit[] = []
  let at = offset
  let open: Edit | null = null
  for (const [operation, text] of diffs) {
    if (operation === DIFF_DELETE || operation === DIFF_INSERT) {
      open ??= { from: at, to: at, insert: '' }
      if (operation === DIFF_DELETE) {
        at += text.length
        open.to = at
      } else {
        open.insert += text
      }
      continue
    }
    if (open) out.push(open)
    open = null
    at += text.length
  }
  if (open) out.push(open)
  return out
}
function whole(old: string, edits: readonly Edit[]): Edit[] {
  const out: Edit[] = []
  for (const edit of edits) {
    let { from, to, insert } = edit
    if (from > 0 && leads(old, from - 1)) {
      from -= 1
      insert = old.charAt(from) + insert
    }
    if (to > 0 && to < old.length && leads(old, to - 1)) {
      insert += old.charAt(to)
      to += 1
    }
    const last = out.at(-1)
    if (last && last.to >= from) {
      last.insert += old.slice(last.to, from) + insert.slice(Math.max(0, last.to - from))
      last.to = Math.max(last.to, to)
    } else {
      out.push({ from, to, insert })
    }
  }
  return out
}
function slid(old: string, list: readonly Edit[]): Edit[] {
  const cuts = (from: number, insert: string) =>
    (isWordChar(charBefore(old, from)) && isWordChar(charAt(insert, 0))) ||
    (isWordChar(charBefore(insert, insert.length)) && isWordChar(charAt(old, from)))
  return list.map((edit, index) => {
    if (edit.from !== edit.to) return edit
    const lineStart = edit.from === 0 || old.charAt(edit.from - 1) === '\n'
    if (lineStart && edit.insert.endsWith('\n')) return edit
    const before = list[index - 1]
    const after = list[index + 1]
    const floor = before ? before.to + 1 : 0
    const limit = after ? after.from - 1 : old.length
    let { from, insert } = edit
    for (let char = charBefore(old, from); char && char !== '\n'; char = charBefore(old, from)) {
      if (from - char.length < floor || !insert.endsWith(char)) break
      insert = char + insert.slice(0, -char.length)
      from -= char.length
    }
    let best = { from, insert }
    let clean = !cuts(from, insert)
    for (let char = charAt(old, from); char && char !== '\n'; char = charAt(old, from)) {
      if (from + char.length > limit || !insert.startsWith(char)) break
      insert = insert.slice(char.length) + char
      from += char.length
      if (!cuts(from, insert) || !clean) {
        best = { from, insert }
        clean = !cuts(from, insert)
      }
    }
    return { from: best.from, to: best.from, insert: best.insert }
  })
}
export type Tidy = 'semantic' | 'operations'
function wordSpan(old: string, edit: Edit): Span {
  const gone = old.slice(edit.from, edit.to)
  const opens = isWordChar(charAt(gone, 0)) || isWordChar(charAt(edit.insert, 0))
  const closes = isWordChar(charBefore(gone, gone.length)) || isWordChar(charBefore(edit.insert, edit.insert.length))
  return {
    from: opens && isWordChar(charBefore(old, edit.from)) ? wordStart(old, edit.from) : edit.from,
    to: closes && isWordChar(charAt(old, edit.to)) ? wordEnd(old, edit.to) : edit.to,
  }
}
function worded(old: string, now: string, list: readonly Edit[]): Edit[] {
  const out: Edit[] = []
  let shift = 0
  let open: { from: number; to: number; change: number } | null = null
  const close = () => {
    if (!open) return
    const at = open.from + shift
    out.push({
      from: open.from,
      to: open.to,
      insert: now.slice(at, at + open.to - open.from + open.change),
    })
    shift += open.change
    open = null
  }
  for (const edit of list) {
    const span = wordSpan(old, edit)
    const change = edit.insert.length - (edit.to - edit.from)
    if (open && span.from <= open.to) {
      open.to = Math.max(open.to, span.to)
      open.change += change
      continue
    }
    close()
    open = { from: span.from, to: span.to, change }
  }
  close()
  return out
}
let memo: Record<Tidy, Map<string, Map<string, readonly Edit[]>>> | null = null
export function remembering<T>(run: () => T): T {
  if (memo) return run()
  memo = { semantic: new Map(), operations: new Map() }
  try {
    return run()
  } finally {
    memo = null
  }
}
export function edits(old: string, now: string, tidy: Tidy): readonly Edit[] {
  if (!memo) return diffed(old, now, tidy)
  const from = memo[tidy].get(old) ?? new Map<string, readonly Edit[]>()
  memo[tidy].set(old, from)
  const known = from.get(now) ?? diffed(old, now, tidy)
  from.set(now, known)
  return known
}
function diffed(old: string, now: string, tidy: Tidy): Edit[] {
  const middle = fold(old, now)
  if (!middle) return []
  const room = { characters: 4 * MOST_DIFFED ** 2 }
  if (tidy === 'semantic') {
    const rough = worded(old, now, slid(old, whole(old, read(old, now, middle, room))))
    const from = middle.from === 0 ? 0 : old.lastIndexOf('\n', middle.from - 1) + 1
    const end = old.indexOf('\n', Math.max(from, middle.to - 1))
    const to = end === -1 ? old.length : end + 1
    const was = old.slice(from, to)
    const will = now.slice(from, now.length - old.length + to)
    const oneLine = (text: string) => text.length <= MOST_DIFFED && !text.slice(0, -1).includes('\n')
    if (!oneLine(was) || !oneLine(will)) return rough
    const byWord = editsOf(compared(spaced(was), spaced(will)), from)
    return wordsIn(old, byWord) < wordsIn(old, rough) ? byWord : rough
  }
  const before = old.slice(middle.from, middle.to)
  if (!before || !middle.insert) return [middle]
  const long = before.length > MOST_DIFFED || middle.insert.length > MOST_DIFFED
  const diffs = (long ? lines : characters)(before, middle.insert, room)
  diffCleanupMerge(diffs)
  diffCleanupEfficiency(diffs)
  return whole(old, editsOf(diffs, middle.from))
}
function read(old: string, now: string, middle: Edit, room: Room): Edit[] {
  const from = middle.from === 0 ? 0 : old.lastIndexOf('\n', middle.from - 1) + 1
  const ends = middle.to === 0 || middle.to === old.length || old.charAt(middle.to - 1) === '\n'
  const newline = ends ? -1 : old.indexOf('\n', middle.to)
  const to = ends ? middle.to : newline === -1 ? old.length : newline + 1
  const after = old.length - to
  const coarse = compared(linesOf(old.slice(from, to)), linesOf(now.slice(from, now.length - after)))
  let run = { gone: '', come: '', kept: '' }
  const runs = [run]
  for (const [operation, text] of coarse) {
    if (operation === DIFF_EQUAL) {
      run.kept += text
      continue
    }
    if (run.kept) runs.push((run = { gone: '', come: '', kept: '' }))
    if (operation === DIFF_DELETE) run.gone += text
    else run.come += text
  }
  const rewrites = (one: { gone: string; come: string }) => one.gone !== '' && one.come !== ''
  const longest = (one: { gone: string; come: string }) => Math.max(one.gone.length, one.come.length)
  const diffs: Diff[] = []
  const open = { gone: '', come: '' }
  const flush = () => {
    if (!open.gone && !open.come) return
    diffs.push(...paired(open.gone, open.come, room))
    open.gone = ''
    open.come = ''
  }
  for (const [index, { gone, come, kept }] of runs.entries()) {
    open.gone += gone
    open.come += come
    const next = runs[index + 1]
    const changes = (one: { gone: string; come: string }) => one.gone !== '' || one.come !== ''
    if (
      next &&
      ((rewrites(open) && rewrites(next) && kept.length <= Math.min(longest(open), longest(next))) ||
        (changes(open) && changes(next) && !kept.trim()))
    ) {
      open.gone += kept
      open.come += kept
      continue
    }
    flush()
    if (kept) diffs.push([DIFF_EQUAL, kept])
  }
  flush()
  return editsOf(diffs, from)
}
function spaced(text: string): string[] {
  const out: string[] = []
  for (const token of tokens(text)) {
    const last = out.pop()
    if (last === undefined) out.push(token)
    else if (/^\s/u.test(token)) out.push(last + token)
    else out.push(last, token)
  }
  return out
}
function wordsIn(old: string, list: readonly Edit[]): number {
  const count = (text: string) => tokens(text).filter((token) => isWordChar(charAt(token, 0))).length
  return list.reduce((sum, edit) => sum + count(old.slice(edit.from, edit.to)) + count(edit.insert), 0)
}
interface Word {
  text: string
  at: number
}
function placed(text: string): Word[] {
  let at = 0
  const all = tokens(text).map((token) => ({ text: token, at: (at += token.length) - token.length }))
  return all.filter((one) => isWordChar(charAt(one.text, 0)))
}
export function wordsKept(old: string, now: string): { at: number; other: number; length: number }[] {
  if (Math.max(old.length, now.length) > MOST_DIFFED) return []
  const [before, after] = [placed(old), placed(now)]
  const coded = coder()
  const codes = (words: readonly Word[]) => Int32Array.from(words, (one) => coded(one.text))
  return matches(codes(before), codes(after), 'held').pairs.flatMap(([one, other]) => {
    const [word, there] = [before[one], after[other]]
    return word && there ? [{ at: word.at, other: there.at, length: word.text.length }] : []
  })
}
export function oneWordEdit(old: string, now: string): Edit[] {
  const one = fold(old, now)
  return one ? worded(old, now, [one]) : []
}
export function wordEdits(old: string, now: string): readonly Edit[] {
  return editsOf(compared(tokens(old), tokens(now)), 0)
}
