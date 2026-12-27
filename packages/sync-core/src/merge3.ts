import { edits, remembering, wordEdits } from '@orden/rooms/diff'

export interface Span {
  from: number
  to: number
}
export interface Edit extends Span {
  insert: string
}
export type Whose = 'local' | 'remote'
export interface Meeting {
  base: Span
  local: readonly Edit[]
  remote: readonly Edit[]
  size: number
}
export interface Analysis {
  local: readonly Edit[]
  remote: readonly Edit[]
  own: Record<Whose, readonly Edit[]>
  meetings: readonly Meeting[]
  alone: Record<Whose, readonly Edit[]>
}
function isInsertion(edit: Edit): boolean {
  return edit.from === edit.to
}
function sameEdit(one: Edit, other: Edit): boolean {
  return one.from === other.from && one.to === other.to && one.insert === other.insert
}
function shared(one: string, other: string): number {
  const [first, second] = one < other ? [one, other] : [other, one]
  return wordEdits(first, second).reduce((left, edit) => left - (edit.to - edit.from), first.length)
}
const ONE_PASSAGE = 16
export const HELD_WHOLE = 8
function heldWhole(one: string, other: string): boolean {
  const [shorter, longer] = one.trim().length <= other.trim().length ? [one, other] : [other, one]
  const words = shorter.trim()
  return words.length >= HELD_WHOLE && longer.includes(words)
}
function samePassage(one: string, other: string): boolean {
  return shared(one, other) > ONE_PASSAGE || heldWhole(one, other)
}
function meets(one: Edit, other: Edit): boolean {
  if (isInsertion(one) && isInsertion(other)) {
    return one.from === other.from && heldWhole(one.insert, other.insert)
  }
  const [insertion, span] = isInsertion(one) ? [one, other] : [other, one]
  if (isInsertion(insertion)) {
    if (span.from < insertion.from && insertion.from < span.to) return true
    const edge = insertion.from === span.from || insertion.from === span.to
    return edge && samePassage(insertion.insert, span.insert)
  }
  return one.from < other.to && other.from < one.to
}
function lineStart(base: string, at: number): number {
  return at === 0 ? 0 : base.lastIndexOf('\n', at - 1) + 1
}
function lineEnd(base: string, at: number): number {
  const newline = base.indexOf('\n', at)
  return newline === -1 ? base.length : newline + 1
}
function wholeLines(base: string, edit: Edit): boolean {
  const ends = edit.to === edit.from || edit.to === base.length || base.charAt(edit.to - 1) === '\n'
  return lineStart(base, edit.from) === edit.from && ends && (edit.insert === '' || edit.insert.endsWith('\n'))
}
function reach(base: string, edit: Edit): Span {
  if (wholeLines(base, edit)) return { from: edit.from, to: edit.to }
  return { from: lineStart(base, edit.from), to: lineEnd(base, edit.to) }
}
function breaks(base: string, edit: Edit): boolean {
  return edit.insert.includes('\n') || base.slice(edit.from, edit.to).includes('\n')
}
const WORDY = /[\p{L}\p{N}]/u
function sameLine(base: string, one: Edit, other: Edit, bare: (span: Span) => boolean): boolean {
  const oneWhole = wholeLines(base, one)
  const otherWhole = wholeLines(base, other)
  if (oneWhole && otherWhole) return false
  const a = reach(base, one)
  const b = reach(base, other)
  const reached = (): boolean => {
    if (a.from === a.to) return b.from < a.from && a.from < b.to
    if (b.from === b.to) return a.from < b.from && b.from < a.to
    return a.from < b.to && b.from < a.to
  }
  if (oneWhole || otherWhole) return reached()
  if (reached() && bare({ from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) })) {
    return true
  }
  if (isInsertion(one) && isInsertion(other) && one.from === other.from) {
    if (!WORDY.test(base.slice(a.from, one.from))) return true
    const after = (edit: Edit) => edit.insert.startsWith('\n')
    const words = (edit: Edit) => !edit.insert.includes('\n')
    if (after(one) && (after(other) || words(other))) return false
    if (after(other) && words(one)) return false
  }
  if (breaks(base, one) || breaks(base, other)) {
    if (one.from <= other.to && other.from <= one.to) return true
    const between = one.to <= other.from ? base.slice(one.to, other.from) : base.slice(other.to, one.from)
    return reached() && !WORDY.test(between)
  }
  return false
}
function ownOf(mine: readonly Edit[], theirs: readonly Edit[]) {
  const local: Edit[] = []
  const remote: Edit[] = []
  let one = 0
  let other = 0
  while (one < mine.length || other < theirs.length) {
    const left = mine[one]
    const right = theirs[other]
    if (left && right && sameEdit(left, right)) {
      one++
      other++
    } else if (left && (!right || left.from < right.from || (left.from === right.from && left.to <= right.to))) {
      local.push(left)
      one++
    } else if (right) {
      remote.push(right)
      other++
    }
  }
  return { local, remote }
}
function grouped(base: string, local: readonly Edit[], remote: readonly Edit[]): Meeting[] {
  const parent = new Map<number, number>()
  const root = (at: number): number => {
    let node = at
    while (parent.get(node) !== undefined && parent.get(node) !== node) {
      node = parent.get(node) ?? node
    }
    return node
  }
  const join = (one: number, other: number) => {
    const a = root(one)
    const b = root(other)
    if (a !== b) parent.set(Math.max(a, b), Math.min(a, b))
  }
  const reaches = remote.map((edit) => reach(base, edit))
  const reachedBy: number[] = []
  for (const span of reaches) reachedBy.push(Math.max(reachedBy.at(-1) ?? 0, span.to))
  const taken: Span[] = []
  for (const edit of [...local, ...remote].sort((a, b) => a.from - b.from)) {
    if (edit.from === edit.to) continue
    const last = taken.at(-1)
    if (last && last.to >= edit.from) last.to = Math.max(last.to, edit.to)
    else taken.push({ from: edit.from, to: edit.to })
  }
  const asked = new Map<string, boolean>()
  const bare = (span: Span): boolean => {
    const key = `${span.from}:${span.to}`
    const known = asked.get(key)
    if (known !== undefined) return known
    let at = span.from
    let words = false
    for (const one of taken) {
      if (one.to <= at) continue
      if (one.from >= span.to) break
      if (WORDY.test(base.slice(at, one.from))) words = true
      at = Math.max(at, one.to)
      if (words || at >= span.to) break
    }
    if (!words && at < span.to && WORDY.test(base.slice(at, span.to))) words = true
    asked.set(key, !words)
    return !words
  }
  const touched = new Set<number>()
  let window = 0
  for (const [index, edit] of local.entries()) {
    const mine = reach(base, edit)
    while (window < remote.length && (reachedBy[window] ?? 0) < mine.from) window++
    for (let at = window; at < remote.length; at++) {
      const other = remote[at]
      const theirs = reaches[at]
      if (!other || !theirs || theirs.from > mine.to) break
      if (!meets(edit, other) && !sameLine(base, edit, other, bare)) continue
      touched.add(index)
      touched.add(local.length + at)
      join(index, local.length + at)
    }
  }
  const groups = new Map<number, { local: Edit[]; remote: Edit[] }>()
  for (const node of [...touched].sort((a, b) => a - b)) {
    const key = root(node)
    const group = groups.get(key) ?? { local: [], remote: [] }
    groups.set(key, group)
    const isLocal = node < local.length
    const edit = isLocal ? local[node] : remote[node - local.length]
    if (edit) (isLocal ? group.local : group.remote).push(edit)
  }
  const meetings: Meeting[] = []
  for (const group of groups.values()) {
    const all = [...group.local, ...group.remote]
    const from = all.map((edit) => edit.from).reduce((low, one) => Math.min(low, one), Infinity)
    const to = all.map((edit) => edit.to).reduce((high, one) => Math.max(high, one), -Infinity)
    const written = all.reduce((sum, edit) => sum + edit.insert.length, 0)
    meetings.push({ base: { from, to }, ...group, size: written + (to - from) })
  }
  return meetings.sort((a, b) => a.base.from - b.base.from)
}
export function analyse(base: string, one: string, other: string): Analysis {
  const [local, remote] = remembering(() => [edits(base, one), edits(base, other)] as const)
  const own = ownOf(local, remote)
  const meetings = grouped(base, own.local, own.remote)
  const met = new Set<Edit>(meetings.flatMap((meeting) => [...meeting.local, ...meeting.remote]))
  const alone = {
    local: own.local.filter((edit) => !met.has(edit)),
    remote: own.remote.filter((edit) => !met.has(edit)),
  }
  return { local, remote, own, meetings, alone }
}
export function ancestorOf(root: string, account: string, ...sides: readonly string[]): string {
  const letters = root.split('')
  for (const side of sides) for (const { from, to } of wordEdits(root, side)) letters.fill('\0', from, to)
  let out = ''
  let at = 0
  let back = false
  const add = (text: string, kept: boolean) => {
    if (!text) return
    out += (kept || back) && /\S$/.test(out) && /^\S/.test(text) ? ` ${text}` : text
    back = kept
  }
  for (const { from, to, insert } of wordEdits(root, account)) {
    add(root.slice(at, from) + insert, false)
    for (const words of letters.slice(from, to).join('').split('\0')) {
      if (words.trim().length > ONE_PASSAGE) add(words, true)
    }
    at = to
  }
  add(root.slice(at), false)
  return out
}
