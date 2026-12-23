import { inCommon, linesOf } from './diff'
import { mergedApart } from './merge3'

interface Line {
  gap: string | null
  text: string
}
type Lines = readonly Line[]
type Places = ReadonlyMap<number, number>
interface Read {
  lead: string
  lines: Lines
  tail: string
}
function read(text: string): Read {
  const lines: Line[] = []
  let [lead, gap, end] = ['', '', '']
  for (const piece of linesOf(text)) {
    if (piece.trim()) {
      end = piece.endsWith('\n') ? '\n' : ''
      if (!lines.length) lead = gap
      lines.push({ gap: lines.length ? gap : null, text: piece.slice(0, piece.length - end.length) })
      gap = ''
    } else gap += piece
  }
  return { lead, lines, tail: end + gap }
}
function alike(one: Lines, other: Lines) {
  const said = (lines: Lines) => lines.map(({ text }) => text)
  return inCommon(said(one), said(other))
}
function chosen(was: string | null, one: string | null, other: string | null): string | null {
  if (one === null || other === null) return one ?? other
  return one === was || (other !== was && other.length > one.length) ? other : one
}
function partsOf(base: Lines, side: Lines, own: Places, others: Places): Lines[] | null {
  const places = new Map([...own].map(([at, here]) => [here, at]))
  const parts: Line[][] = [[]]
  for (const [here, line] of side.entries()) {
    const at = places.get(here)
    if (at === undefined || others.has(at)) {
      parts.at(-1)?.push(line)
      if (at !== undefined) parts.push([])
    } else if (line.gap !== base[at]?.gap) return null
  }
  return parts
}
function united(one: Lines, other: Lines, free: (text: string) => boolean): Lines | null {
  const out: Line[] = []
  let [from, until] = [0, 0]
  for (const [here, there] of [...alike(one, other), [one.length, other.length] as const]) {
    const [mine, theirs] = [one.slice(from, here), other.slice(until, there)]
    if (mine.length && theirs.length) return null
    const added = [...mine, ...theirs]
    if (added.some(({ text }) => !free(text))) return null
    out.push(...added)
    const [line, same] = [one[here], other[there]]
    if (line && same) out.push({ text: line.text, gap: chosen('', line.gap, same.gap) })
    from = here + 1
    until = there + 1
  }
  return out
}
function joined(base: Lines, one: Lines, other: Lines): Lines | null {
  const [own, others] = [new Map(alike(base, one)), new Map(alike(base, other))]
  const [mine, theirs] = [partsOf(base, one, own, others), partsOf(base, other, others, own)]
  if (!mine || !theirs) return null
  const known = new Set(base.map(({ text }) => text))
  const left = new Set([...one, ...other].map(({ text }) => text))
  const out: Line[] = []
  let [part, changed] = [0, false]
  for (const at of [...base.keys(), base.length]) {
    const was = base[at]
    if (was && !own.has(at) && !others.has(at) && !left.has(was.text)) changed = true
    if (was && !(own.has(at) && others.has(at))) continue
    const [here, there] = [mine[part] ?? [], theirs[part] ?? []]
    const free = changed ? (text: string) => known.has(text) : () => true
    const both = united(was ? here.slice(0, -1) : here, was ? there.slice(0, -1) : there, free)
    if (!both) return null
    out.push(...both)
    if (was) {
      const [mineGap, theirGap] = [here.at(-1)?.gap ?? null, there.at(-1)?.gap ?? null]
      const only = mineGap === null ? theirGap : theirGap === null ? mineGap : null
      if (was.gap !== null && only !== null && only !== was.gap) return null
      out.push({ text: was.text, gap: chosen(was.gap, mineGap, theirGap) })
    }
    part++
    changed = false
  }
  return out
}
function countsOf(text: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const line of text.split('\n')) if (line.trim()) counts.set(line, (counts.get(line) ?? 0) + 1)
  return counts
}
function keepsCount(base: string, local: string, remote: string, merged: string): boolean {
  const [was, one, other, now] = [countsOf(base), countsOf(local), countsOf(remote), countsOf(merged)]
  return [...new Set([...one.keys(), ...other.keys()])].every((line) => {
    const [mine, theirs] = [one.get(line) ?? 0, other.get(line) ?? 0]
    const [least, most] = mine < theirs ? [mine, theirs] : [theirs, mine]
    const before = was.get(line) ?? 0
    if (before > 1 && least < before) return false
    return (now.get(line) ?? 0) === Math.min(most, Math.max(least, mine + theirs - before))
  })
}
function byLines(base: string, local: string, remote: string): string | null {
  const [was, mine, theirs] = [read(base), read(local), read(remote)]
  for (const { lead, lines, tail } of [mine, theirs]) {
    if (!lines.length || lead !== was.lead || (tail.length > 1 && tail !== was.tail)) return null
  }
  const lines = joined(was.lines, mine.lines, theirs.lines)
  if (!lines?.length) return null
  const said = lines.map(({ gap, text }, at) => (at ? (gap ?? '') : '') + text).join('\n')
  const out = `${was.lead}${said}${chosen(was.tail, mine.tail, theirs.tail) ?? ''}`
  return keepsCount(base, local, remote, out) ? out : null
}
export function mergedOn(base: string, local: string, remote: string): string {
  return byLines(base, local, remote) ?? mergedApart(base, local, remote)
}
