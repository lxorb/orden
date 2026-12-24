import { barsEscaped, cellsOf } from '@orden/markdown/table-row'
import { blocksOf } from './blocks'
import { coder, inCommon, linesOf } from './diff'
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
  return runs.flatMap((run) => {
    const said = text.slice(run.from, run.to)
    const rows = said.split('\n').map(rowFrom)
    const [names, marks] = [rows[0]?.cells.map((name) => name.trim()), rows[1]?.cells]
    if (!names?.length || names.length !== marks?.length || !marks.every((mark) => DELIMITER.test(mark))) return []
    if (rows.some(({ cells }) => cells.length > names.length)) return []
    const words = rows.flatMap(({ cells }, at) => (at === 1 ? [] : cells.map((cell) => cell.trim()).filter(Boolean)))
    return [{ ...run, text: said, rows, names, words }]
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
function inPlace(found: number[], before: number, alike: (at: number) => boolean = () => true): number[] {
  const known = new Set(found)
  return found.map((old, at) => (old < 0 && found.length === before && !known.has(at) && alike(at) ? at : old))
}
function sameNames(was: Table, now: Table): number[] {
  const under = ({ rows }: Table, at: number) =>
    rows
      .slice(HEAD)
      .map(({ cells }) => cells[at]?.trim() ?? '')
      .filter(Boolean)
  const alike = (old: number, at: number) => {
    const [one, other] = [under(was, old), under(now, at)]
    return shared(one, other) * 2 >= Math.min(one.length, other.length)
  }
  const [before, after] = [placesOf(was.names), placesOf(now.names)]
  const found = now.names.map((name, at) => {
    const [places, own] = [before.get(name) ?? [], after.get(name) ?? []]
    const old = places[own.indexOf(at)] ?? -1
    return old >= 0 && (places.length === own.length || alike(old, at)) ? old : -1
  })
  return inPlace(found, was.names.length, (at) => alike(at, at))
}
function likest(was: readonly Cells[], now: readonly Cells[], likeness: typeof shared): number[] {
  const free = placesOf(was.map((cells) => JSON.stringify(cells)))
  const out = now.map((cells) => free.get(JSON.stringify(cells))?.shift() ?? -1)
  const left = new Set([...free.values()].flat().sort((one, other) => one - other))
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
    list.slice(HEAD).map(({ cells }, at) => {
      const known = kept.map((pair) => cells[pair[which]]?.trim() ?? '')
      return known.some(Boolean) || !cells.some((cell) => cell.trim()) ? known : [`${which}\n${at}`]
    })
  const filled = (cells: Cells) => cells.filter(Boolean).length
  const same = (one: Cells, other: Cells) => {
    const count = one.filter((cell, at) => cell && cell === other[at]).length
    return count * 2 < Math.min(filled(one), filled(other)) ? 0 : count
  }
  const found = likest(cellsBy(was.rows, 0), cellsBy(rows, 1), same)
  const rowOf = [0, 1, ...found.map((row) => (row < 0 ? row : row + HEAD))]
  const wrote = { columns: new Set<number>(), rows: new Set<number>() }
  for (const [at, { cells }] of rows.entries()) {
    for (const [place, cell] of cells.entries()) {
      const [row, column] = [rowOf[at] ?? -1, columnOf[place] ?? -1]
      if (at === 1 || !cell.trim() || cell.trim() === was.rows[row]?.cells[column]?.trim()) continue
      wrote.columns.add(column)
      wrote.rows.add(row)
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
  let after = 0
  for (const [at, from] of then.from.entries()) {
    if (met.has(at)) after = out.findIndex(([, , far]) => far === at) + 1
    else if (from < 0 || (!first.from.includes(from) && then.wrote.has(from))) out.splice(after++, 0, [from, -1, at])
  }
  return swapped ? out.map(([from, at, far]) => [from, far, at]) : out
}
function together(was: Table, local: Table, remote: Table, both: Both): string {
  const [one, other] = [sideOf(was, local), sideOf(was, remote)]
  const columnsIn = ({ names, columnOf, wrote }: Side): Line => ({ from: columnOf, said: names, wrote: wrote.columns })
  const rowsIn = ({ rows, rowOf, wrote }: Side): Line => {
    const said = rows.map(({ cells }) => JSON.stringify(cells.map((cell) => cell.trim())))
    return { from: rowOf, said, wrote: wrote.rows }
  }
  const columns = inTurn(columnsIn(one), columnsIn(other))
  const texts = [was, one, other]
  const settled = ([old, one, other]: (string | undefined)[], clash: Both): string | undefined => {
    if (one === undefined || other === undefined) return one ?? other ?? old
    const [before = '', mine, theirs] = [old?.trim(), one.trim(), other.trim()]
    if (mine === theirs) return one.length < other.length ? other : one
    return mine === before ? other : theirs === before ? one : clash(before, mine, theirs)
  }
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
function putBack(base: string, side: string, table: Table): Swap {
  const [old, now] = [linesOf(base), linesOf(side)]
  const coded = coder()
  const line = linesOf(base.slice(0, table.from)).length
  const above = inCommon(Int32Array.from(old, coded), Int32Array.from(now, coded)).filter(([at]) => at < line)
  const from = now.slice(0, (above.at(-1)?.[1] ?? -1) + 1).join('').length
  const [before, after] = [side.slice(0, from), side.slice(from)]
  const opens = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  return { from, to: from, now: `${opens}${table.text}\n${after.startsWith('\n') ? '' : '\n'}` }
}
export function withTables(base: string, local: string, remote: string, both: Both): Three<string> | null {
  if (!base.includes('|')) return null
  const texts: Three<string> = [base, local, remote]
  const [before, ...tables] = texts.map(tablesIn) as Three<Table[]>
  const words = (list: readonly Table[]) => list.map((table) => table.words)
  const found = tables.map((list) => inPlace(likest(words(before), words(list), shared), before.length))
  const swaps: Three<Swap[]> = [[], [], []]
  for (const [at, was] of before.entries()) {
    const [mine, theirs] = found.map((list, side) => tables[side]?.[list.indexOf(at)])
    if (mine?.text === was.text || theirs?.text === was.text || mine?.text === theirs?.text) continue
    if (mine && theirs) {
      const now = together(was, mine, theirs, both)
      for (const [side, { from, to }] of [was, mine, theirs].entries()) swaps[side]?.push({ from, to, now })
      continue
    }
    const kept = mine ?? theirs
    const [stands, gone] = mine ? ([1, 2] as const) : ([2, 1] as const)
    if (!kept || was.text.split('\n').some((line, row) => row !== 1 && texts[gone].includes(line))) continue
    if (sideOf(was, kept).wrote.rows.size) swaps[gone].push(putBack(base, texts[gone], was))
    else swaps[stands].push({ from: kept.from, to: kept.to, now: was.text })
  }
  if (!swaps.flat().length) return null
  return texts.map((text, side) =>
    (swaps[side] ?? [])
      .sort((one, other) => other.from - one.from)
      .reduce((said, { from, to, now }) => said.slice(0, from) + now + said.slice(to), text),
  ) as Three<string>
}
