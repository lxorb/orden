import { coder, inCommon, linesOf } from './diff'
import { mergedApart } from './merge3'

interface Line {
  gap: string | null
  text: string
  code: number
}
type Lines = readonly Line[]
type Places = ReadonlyMap<number, number>
interface Read {
  lead: string
  lines: Lines
  tail: string
}
interface Part {
  added: Line[]
  gap: string | null
}
interface Counts {
  was: Int32Array
  one: Int32Array
  other: Int32Array
}
function read(text: string, coded: (line: string) => number): Read {
  const lines: Line[] = []
  let [lead, gap, end] = ['', '', '']
  for (const piece of linesOf(text)) {
    if (piece.trim()) {
      end = piece.endsWith('\n') ? '\n' : ''
      if (!lines.length) lead = gap
      const said = piece.slice(0, piece.length - end.length)
      lines.push({ gap: lines.length ? gap : null, text: said, code: coded(said) })
      gap = ''
    } else gap += piece
  }
  return { lead, lines, tail: end + gap }
}
function alike(one: Lines, other: Lines) {
  const codes = (lines: Lines) => Int32Array.from(lines, ({ code }) => code)
  return inCommon(codes(one), codes(other))
}
function chosen(was: string | null, one: string | null, other: string | null): string | null {
  if (one === null || other === null) return one ?? other
  return one === was || (other !== was && other.length > one.length) ? other : one
}
function partsOf(base: Lines, side: Lines, own: Places, others: Places): Part[] | null {
  const places = new Map([...own].map(([at, here]) => [here, at]))
  let part: Part = { added: [], gap: null }
  const parts = [part]
  for (const [here, line] of side.entries()) {
    const at = places.get(here)
    if (at === undefined) part.added.push(line)
    else if (others.has(at)) {
      part.gap = line.gap
      parts.push((part = { added: [], gap: null }))
    } else if (line.gap !== base[at]?.gap) return null
  }
  return parts
}
function united(one: Lines, other: Lines, free: (line: Line) => boolean): Lines | null {
  if (!one.length && !other.length) return one
  const pairs = alike(one, other)
  if (!pairs) return null
  const out: Line[] = []
  let [from, until] = [0, 0]
  for (const [here, there] of [...pairs, [one.length, other.length] as const]) {
    const [mine, theirs] = [one.slice(from, here), other.slice(until, there)]
    if (mine.length && theirs.length) return null
    const added = [...mine, ...theirs]
    if (!added.every(free)) return null
    out.push(...added)
    const [line, same] = [one[here], other[there]]
    if (line && same) out.push({ ...line, gap: chosen('', line.gap, same.gap) })
    from = here + 1
    until = there + 1
  }
  return out
}
function joined(base: Lines, one: Lines, other: Lines, counts: Counts): Lines | null {
  const near = alike(base, one)
  const far = near && alike(base, other)
  if (!far) return null
  const [own, others] = [new Map(near), new Map(far)]
  const [mine, theirs] = [partsOf(base, one, own, others), partsOf(base, other, others, own)]
  if (!mine || !theirs) return null
  const known = ({ code }: Line) => (counts.was[code] ?? 0) > 0
  const left = ({ code }: Line) => (counts.one[code] ?? 0) + (counts.other[code] ?? 0) > 0
  const out: Line[] = []
  let [part, changed] = [0, false]
  for (let at = 0; at <= base.length; at++) {
    const was = base[at]
    if (was && !(own.has(at) && others.has(at))) {
      changed ||= !own.has(at) && !others.has(at) && !left(was)
      continue
    }
    const [here, there] = [mine[part], theirs[part]]
    if (!here || !there) return null
    const both = united(here.added, there.added, changed ? known : () => true)
    if (!both) return null
    out.push(...both)
    if (was) {
      const only = here.gap === null ? there.gap : there.gap === null ? here.gap : null
      if (was.gap !== null && only !== null && only !== was.gap) return null
      out.push({ ...was, gap: chosen(was.gap, here.gap, there.gap) })
    }
    part++
    changed = false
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
function byLines(base: string, local: string, remote: string): string | null {
  const coded = coder()
  const [was, mine, theirs] = [read(base, coded), read(local, coded), read(remote, coded)]
  for (const { lead, lines, tail } of [mine, theirs]) {
    if (!lines.length || lead !== was.lead || (tail.length > 1 && tail !== was.tail)) return null
  }
  const most = was.lines.length + mine.lines.length + theirs.lines.length
  const countsOf = (lines: Lines) => {
    const counts = new Int32Array(most)
    for (const { code } of lines) counts[code] = (counts[code] ?? 0) + 1
    return counts
  }
  const counts = { was: countsOf(was.lines), one: countsOf(mine.lines), other: countsOf(theirs.lines) }
  const lines = joined(was.lines, mine.lines, theirs.lines, counts)
  if (!lines?.length || !keepsCount(counts, countsOf(lines))) return null
  const said = lines.map(({ gap, text }, at) => (at ? (gap ?? '') : '') + text).join('\n')
  return `${was.lead}${said}${chosen(was.tail, mine.tail, theirs.tail) ?? ''}`
}
export function mergedOn(base: string, local: string, remote: string): string {
  return byLines(base, local, remote) ?? mergedApart(base, local, remote)
}
