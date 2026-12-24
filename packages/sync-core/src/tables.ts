import { barsEscaped, cellsOf } from '@orden/markdown/table-row'
import { blocksOf } from './blocks'
import { coder, inCommon, linesOf } from '@orden/rooms/diff'
import type { Span } from './merge3'

type Cells = readonly string[]
interface Row {
  lead: string
  cells: string[]
  tail: string
}
interface Table extends Span {
  text: string
  rows: Row[]
  names: string[]
  words: string[]
}
interface Side {
  rows: Row[]
  names: string[]
  columnOf: number[]
  rowOf: number[]
  wrote: Record<'columns' | 'rows', ReadonlySet<number>>
}
type Three<T> = [T, T, T]
type Swap = Span & { now: string }
type Both = (base: string, one: string, other: string) => string
const HEAD = 2
const MOST_PAIRS = 40_000
const LOOKED = 8
const DELIMITER = /^\s*:?-+:?\s*$/
const AFTER_CELLS = /^[ \t]*(?:<!--.*-->)?[ \t]*(?:\^[A-Za-z0-9-]+)?\s*$/
function rowFrom(line: string): Row {
  const [lead = '', ...cells] = cellsOf(line)
  const tail = AFTER_CELLS.test(cells.at(-1) ?? '') ? `|${cells.pop() ?? ''}` : ''
  return { lead, cells, tail }
}
function tablesIn(text: string): Table[] {
  const runs: Span[] = []
  for (const { from, to, kind } of blocksOf(text)) {
    if (kind !== 'row') continue
    const last = runs.at(-1)
    if (last?.to === from - 1) last.to = to
    else runs.push({ from, to })
  }
  return runs.flatMap(({ from, to: last }) => {
    const to = text.charAt(last - 1) === '\r' ? last - 1 : last
    const said = text.slice(from, to).replaceAll('\r\n', '\n')
    const rows = said.split('\n').map(rowFrom)
    const [names, marks] = [rows[0]?.cells.map((name) => name.trim()), rows[1]?.cells]
    if (!names?.length || names.length !== marks?.length || !marks.every((mark) => DELIMITER.test(mark))) return []
    if (rows.some(({ cells }) => cells.length > names.length)) return []
    const words = rows.flatMap(({ cells }, at) => (at === 1 ? [] : cells.map((cell) => cell.trim()).filter(Boolean)))
    return [{ from, to, text: said, rows, names, words }]
  })
}
function placesOf(list: Cells): Map<string, number[]> {
  const out = new Map<string, number[]>()
  for (const [at, one] of list.entries()) {
    const places = out.get(one) ?? []
    out.set(one, places)
    places.push(at)
  }
  return out
}
function shared(one: Cells, other: Cells): number {
  const words = new Set(one)
  return other.filter((word) => words.has(word)).length
}
const half = (count: number, one: number, other: number, even: boolean) =>
  count * 2 >= Math.min(one, other) && (even || count > 0)
type Alike = (place: number, at: number, even: boolean) => boolean
const inPlace = (found: readonly number[], before: number, alike: Alike) =>
  placed(placed(found, before, alike, false), before, alike, true)
function placed(found: readonly number[], before: number, alike: Alike, even: boolean): number[] {
  const taken = new Set(found)
  const ends: { from: number; at: number }[] = []
  for (let at = found.length - 1, end = { from: before, at: at + 1 }; at >= 0; at--) {
    const from = found[at] ?? -1
    if (from >= 0) end = { from, at }
    ends[at] = end
  }
  let [next, start] = [0, 0]
  return found.map((old, at) => {
    const end = ends[at] ?? { from: 0, at }
    const same = end.from - next === end.at - start
    let place = even ? next + at - start : next
    const last = old < 0 && (same || !even) ? Math.min(end.from, even ? place + 1 : next + LOOKED) : 0
    while (place < last && (taken.has(place) || !alike(place, at, even))) place++
    const now = place < last ? place : old
    taken.add(now)
    if (now >= 0) [next, start] = [now + 1, at + 1]
    return now
  })
}
function lettersAlike(one: Cells = [], other: Cells = []): boolean {
  const [mine, theirs] = [one.join(' '), other.join(' ')]
  if (!mine || !theirs) return false
  if (shared(mine.split(/\s+/), theirs.split(/\s+/))) return true
  const codes = (text: string) => Int32Array.from({ length: text.length }, (_, at) => text.charCodeAt(at))
  return inCommon(codes(mine), codes(theirs)).length * 2 >= Math.max(mine.length, theirs.length)
}
function sameNames(was: Table, now: Table): number[] {
  const under = ({ rows }: Table, at: number) =>
    rows
      .slice(HEAD)
      .map(({ cells }) => cells[at]?.trim() ?? '')
      .filter(Boolean)
  const alike: Alike = (old, at, even) => {
    const [one, other] = [under(was, old), under(now, at)]
    return half(shared(one, other), one.length, other.length, even)
  }
  const [before, after] = [placesOf(was.names), placesOf(now.names)]
  const found = now.names.map((name, at) => {
    const [places, own] = [before.get(name) ?? [], after.get(name) ?? []]
    const old = places[own.indexOf(at)] ?? -1
    return old >= 0 && (places.length === own.length || alike(old, at, true)) ? old : -1
  })
  return inPlace(found, was.names.length, alike)
}
function likest(was: readonly Cells[], now: readonly Cells[], likeness: typeof shared): number[] {
  const [before, after] = [was, now].map((list) => list.map((cells) => JSON.stringify(cells))) as [string[], string[]]
  const [more, least] = [before.length - after.length, Math.min(before.length, after.length)]
  let [top, end] = [0, 0]
  while (top < least && before[top] === after[top]) top++
  while (end < least - top && before.at(-1 - end) === after.at(-1 - end)) end++
  const free = placesOf(before.slice(top, before.length - end))
  const out = after.map((said, at) => {
    if (at < top) return at
    if (at >= after.length - end) return at + more
    return (free.get(said)?.shift() ?? -1 - top) + top
  })
  const left = new Set(
    [...free.values()]
      .flat()
      .map((at) => at + top)
      .sort((one, other) => one - other),
  )
  const open = out.flatMap((place, at) => (place < 0 ? [at] : []))
  if (left.size * open.length > MOST_PAIRS) return out
  const pairs = open.flatMap((at) =>
    [...left].map((place) => ({ at, place, same: likeness(was[place] ?? [], now[at] ?? []) })),
  )
  for (const { at, place, same } of pairs.sort((one, other) => other.same - one.same)) {
    if (same && (out[at] ?? 0) < 0 && left.delete(place)) out[at] = place
  }
  return out
}
function sideOf(was: Table, now: Table): Side {
  const { rows, names } = now
  const columnOf = sameNames(was, now)
  const kept = columnOf.flatMap((column, at) => (column < 0 ? [] : [[column, at] as const]))
  const cellsBy = (list: readonly Row[], which: 0 | 1) =>
    list.slice(HEAD).map(({ cells, tail }, at) => {
      const known = [tail.slice(1).trim(), ...kept.map((pair) => cells[pair[which]]?.trim() ?? '')]
      return known.some(Boolean) || !cells.some((cell) => cell.trim()) ? known : [`${which}\n${at}`]
    })
  const [before, after] = [cellsBy(was.rows, 0), cellsBy(rows, 1)]
  const filled = (cells: Cells) => cells.filter(Boolean).length
  const apart = (one: Cells, other: Cells) => !!one[0] && !!other[0] && one[0] !== other[0]
  const same = (one: Cells, other: Cells) => {
    if (apart(one, other)) return 0
    const count = one.filter((cell, at) => cell && cell === other[at]).length
    return (one[0] && one[0] === other[0]) || half(count, filled(one), filled(other), false) ? count : 0
  }
  const found = inPlace(likest(before, after, same), before.length, (place, at, even) => {
    const [one, other] = [before[place] ?? [], after[at] ?? []]
    const known = [one, other].filter((cells) => !cells[0]?.includes('\n'))
    if (known.length < 2) return even && known.length === 1
    const [mine, theirs] = known.map((cells) => cells.filter((_, column) => one[column] && other[column]))
    if (!mine?.length) return even && !(filled(one) && filled(other))
    return !apart(one, other) && lettersAlike(mine, theirs)
  })
  const rowOf = [0, 1, ...found.map((row) => (row < 0 ? row : row + HEAD))]
  const wrote = { columns: new Set<number>(), rows: new Set<number>() }
  for (const [at, { cells, tail }] of rows.entries()) {
    const own = rowOf[at] ?? -1
    if (tail.slice(1).trim() && tail.trim() !== was.rows[own]?.tail.trim()) wrote.rows.add(own)
    for (const [place, cell] of cells.entries()) {
      const column = columnOf[place] ?? -1
      if (at === 1 || !cell.trim() || cell.trim() === was.rows[own]?.cells[column]?.trim()) continue
      wrote.columns.add(column)
      wrote.rows.add(own)
    }
  }
  return { rows, names, columnOf, rowOf, wrote }
}
interface Line {
  from: readonly number[]
  said: Cells
  wrote: ReadonlySet<number>
}
function inTurn(one: Line, other: Line): Three<number>[] {
  const known = [one, other].map(({ from }) => from.filter((at) => at >= 0))
  const [turned, stood] = known.map((list) => list.some((at, place) => at < (list[place - 1] ?? 0)))
  const swapped = !turned && !!stood
  const [first, then] = swapped ? [other, one] : [one, other]
  const places = new Map(then.from.map((from, at) => [from < 0 ? (then.said[at] ?? '') : from, at]))
  places.delete('')
  const met = new Set<number>()
  const out: Three<number>[] = []
  for (const [at, from] of first.from.entries()) {
    const there = places.get(from < 0 ? (first.said[at] ?? '') : from) ?? -1
    const far = met.has(there) ? -1 : there
    if (far < 0 && from >= 0 && !first.wrote.has(from)) continue
    met.add(far)
    out.push([from, at, far])
  }
  const held = new Set(first.from)
  const behind = new Map<number, Three<number>[]>()
  let after = -1
  for (const [at, from] of then.from.entries()) {
    if (met.has(at)) after = at
    else if (from < 0 || (!held.has(from) && then.wrote.has(from))) {
      const here = behind.get(after) ?? []
      behind.set(after, here)
      here.push([from, -1, at])
    }
  }
  const all = out.flatMap((line) => [line, ...(line[2] < 0 ? [] : (behind.get(line[2]) ?? []))])
  return [...(behind.get(-1) ?? []), ...all].map(([from, at, far]) => (swapped ? [from, far, at] : [from, at, far]))
}
function settled([old, one, other]: (string | undefined)[], clash: Both): string | undefined {
  if (one === undefined || other === undefined) return one ?? other ?? old
  const [before = '', mine, theirs] = [old?.trim(), one.trim(), other.trim()]
  if (mine === theirs) return one.length < other.length ? other : one
  return mine === before ? other : theirs === before ? one : clash(before, mine, theirs)
}
function together(was: Table, local: Table, remote: Table, both: Both): string {
  const [one, other] = [sideOf(was, local), sideOf(was, remote)]
  const columnsIn = ({ names, columnOf, wrote }: Side): Line => ({ from: columnOf, said: names, wrote: wrote.columns })
  const rowsIn = ({ rows, rowOf, wrote }: Side): Line => {
    const said = rows.map(({ cells, tail }) => JSON.stringify([...cells, tail.slice(1)].map((cell) => cell.trim())))
    return { from: rowOf, said, wrote: wrote.rows }
  }
  const columns = inTurn(columnsIn(one), columnsIn(other))
  const texts = [was, one, other]
  return inTurn(rowsIn(one), rowsIn(other))
    .map((places, line) => {
      const rows = texts.map((text, at) => text.rows[places[at] ?? -1])
      const cells = columns.map((column) => {
        const of = (list: readonly (Row | undefined)[]) => list.map((row, at) => row?.cells[column[at] ?? -1])
        const marks = line === 1 ? of(rows).map((mark) => mark?.replace(/-+/, '---')) : null
        const clash: Both = (...words) => ` ${marks ? words[1] : barsEscaped(both(...words))} `
        const blank = () => ' '.repeat(of(texts.map((text) => text.rows[0])).find((cell) => cell)?.length ?? 1)
        return settled(marks ?? of(rows), clash) ?? blank()
      })
      const [lead = '', tail = ''] = (['lead', 'tail'] as const).map((end) =>
        settled(
          rows.map((row) => row?.[end]),
          (_, mine) => mine,
        ),
      )
      return `${lead}|${cells.join('|')}${tail}`
    })
    .join('\n')
}
function putBack(base: string, side: string, was: Span, table: string, others: readonly Span[] = []): Swap {
  const [now, coded] = [linesOf(side), coder()]
  const [old, own] = [linesOf(base), now].map((list) => Int32Array.from(list, (line) => coded(line.trimEnd())))
  const line = linesOf(base.slice(0, was.from)).length
  const above = old && own ? inCommon(old, own).filter(([at]) => at < line) : []
  const under = now.slice(0, (above.at(-1)?.[1] ?? -1) + 1).join('').length
  const from = others.find((other) => other.from < under && under <= other.to)?.to ?? under
  const [before, after] = [side.slice(0, from), side.slice(from)]
  const ends = /(?:\r?\n)*$/.exec(before)?.[0].split('\n').length ?? 1
  const opens = before ? '\n'.repeat(Math.max(0, 3 - ends)) : ''
  return { from, to: from, now: `${opens}${table}\n${!after || /^\r?\n/.test(after) ? '' : '\n'}` }
}
function swapped(base: string, text: string, swaps: readonly Swap[]): string {
  const end = /\r?\n/.exec(text + base)?.[0] ?? '\n'
  return [...swaps]
    .reverse()
    .sort((one, other) => other.from - one.from || other.to - one.to)
    .reduce((said, { from, to, now }) => said.slice(0, from) + now.replaceAll('\n', end) + said.slice(to), text)
}
export function withTables(base: string, local: string, remote: string, both: Both): Three<string> {
  const texts: Three<string> = [base, local, remote]
  if (!base.includes('|')) return texts
  const [before, ...tables] = texts.map(tablesIn) as Three<Table[]>
  const words = (list: readonly Table[]) => list.map((table) => table.words)
  const found = tables.map((list) =>
    inPlace(
      likest(words(before), words(list), shared),
      before.length,
      (place, at, even) => even || lettersAlike(before[place]?.words, list[at]?.words),
    ),
  )
  const others = tables.map((list, side) => {
    const known = list.filter((_, at) => (found[side]?.[at] ?? -1) >= 0)
    return swapped(
      base,
      texts[side + 1] ?? '',
      known.map(({ from, to }) => ({ from, to, now: '' })),
    )
  })
  const swaps: Three<Swap[]> = [[], [], []]
  for (const [at, was] of before.entries()) {
    const [mine, theirs] = found.map((list, side) => tables[side]?.[list.indexOf(at)])
    const put = (now: string) => {
      for (const [side, one] of [was, mine, theirs].entries()) {
        const blank = now ? 0 : (/^(?:\r?\n){1,2}/.exec(texts[side]?.slice(one?.to) ?? '')?.[0].length ?? 0)
        if (one) swaps[side]?.push({ from: one.from, to: one.to + blank, now })
      }
    }
    if (mine && theirs) {
      put(settled([was.text, mine.text, theirs.text], () => together(was, mine, theirs, both)) ?? '')
      continue
    }
    const left = [mine ? '' : others[0], theirs ? '' : others[1]].join('\n')
    if (was.text.split('\n').some((line, row) => row !== 1 && left.includes(line.trimEnd()))) continue
    const kept = mine ?? theirs
    const back = !!kept && sideOf(was, kept).wrote.rows.size > 0
    put(back ? kept.text : '')
    const gone = mine ? 2 : 1
    if (back) swaps[gone].push(putBack(base, texts[gone], was, kept.text, tables[gone - 1]))
  }
  return texts.map((text, side) => swapped(base, text, swaps[side] ?? [])) as Three<string>
}
