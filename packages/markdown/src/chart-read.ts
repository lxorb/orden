import { flowItems, listItem, uncommented, unquoted } from './yaml'

type ChartKind = 'bar' | 'line' | 'scatter' | 'pie' | 'donut' | 'radar' | 'polar'
interface Series {
  title: string
  data: number[]
}
export interface Chart {
  kind: ChartKind
  title: string | null
  labels: string[]
  series: Series[]
}
const KINDS = new Map<string, ChartKind>([
  ...(['bar', 'line', 'scatter', 'pie', 'donut', 'radar', 'polar'] as const).map((kind): [string, ChartKind] => [
    kind,
    kind,
  ]),
  ['doughnut', 'donut'],
  ['polararea', 'polar'],
])
const MOST_POINTS = 200
const MOST_SERIES = 12
function numberOf(written: string): number | null {
  const read = unquoted(written)
  const value = Number(read)
  return read !== '' && Number.isFinite(value) ? value : null
}
function flowsJoined(lines: readonly string[]): string[] {
  const out: string[] = []
  const last = lines.reduce((found, line, at) => (line.includes(']') ? at : found), -1)
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ''
    const close =
      at < last && /^\s*(?:-\s+)?[^\s:#]+\s*:\s*\[[^\]]*$/u.test(line)
        ? lines.findIndex((one, below) => below > at && one.includes(']'))
        : -1
    out.push(close === -1 ? line : [line, ...lines.slice(at + 1, close + 1)].join(' '))
    if (close !== -1) at = close
  }
  return out
}
function valueOf(written: string): string {
  const value = written.trim()
  if (!value.startsWith('[')) return uncommented(written)
  let depth = 0
  let quote = ''
  let before = ''
  for (let at = 0; at < value.length; at++) {
    const char = value.charAt(at)
    if (quote) {
      if (char === quote) quote = ''
    } else if ((char === '"' || char === "'") && (before === '[' || before === ',')) {
      quote = char
    } else if (char === '[') depth++
    else if (char === ']' && --depth === 0) return value.slice(0, at + 1)
    if (char.trim()) before = char
  }
  return value
}
function pair(line: string): { indent: number; key: string; value: string; written: string } | null {
  const indent = line.length - line.trimStart().length
  const rest = line.trim().replace(/^-\s*/, '')
  const at = rest.indexOf(':')
  if (at <= 0) return null
  const written = rest.slice(at + 1)
  return { indent, key: rest.slice(0, at).trim().toLowerCase(), value: valueOf(written), written }
}
export function readChart(source: string): Chart | null {
  const lines = flowsJoined(source.split('\n'))
  let kind: ChartKind | null = 'bar'
  let title: string | null = null
  let labels: string[] = []
  const series: Series[] = []
  let inSeries = false
  let list: { column: number; into: (item: string) => void } | null = null
  for (const line of lines) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    const item = listItem(line)
    const margin = line.length - line.trimStart().length
    if (list && item !== null && margin >= list.column) {
      list.into(uncommented(item))
      continue
    }
    list = null
    const found = pair(line)
    const listed = line.trimStart().startsWith('-')
    if (found === null && listed && inSeries && item !== null) {
      const one = numberOf(uncommented(item))
      if (one === null) continue
      if (series.at(-1)?.title !== '') series.push({ title: '', data: [] })
      series.at(-1)?.data.push(one)
      continue
    }
    if (found === null) continue
    if (found.indent === 0 && !listed) {
      if (found.key === 'series') {
        const inline = flowItems(found.value)
        inSeries = inline === null
        if (inline) series.push({ title: '', data: numbers(found.value) })
        continue
      }
      inSeries = false
      if (found.key === 'type') kind = KINDS.get(unquoted(found.value).toLowerCase()) ?? null
      else if (found.key === 'title') title = unquoted(found.value || found.written) || null
      else if (found.key === 'labels') {
        if (found.value.trim() === '') {
          labels = []
          list = { column: 0, into: (one) => labels.push(unquoted(one)) }
        } else labels = flowItems(found.value) ?? [unquoted(found.value)]
      }
      continue
    }
    if (!inSeries) continue
    if (listed) series.push({ title: '', data: [] })
    const current = series.at(-1)
    if (!current) continue
    if (found.key === 'title' || found.key === 'label') current.title = unquoted(found.value)
    else if (found.key === 'data') {
      current.data = numbers(found.value)
      if (found.value.trim() === '') {
        const dash = listed ? line.trimStart().length - line.trimStart().slice(1).trimStart().length : 0
        list = {
          column: found.indent + dash,
          into: (one) => current.data.push(numberOf(one) ?? 0),
        }
      }
    }
  }
  const drawn = series
    .filter((one) => one.data.length > 0)
    .map((one) => ({ ...one, data: one.data.slice(0, MOST_POINTS) }))
  if (drawn.length === 0 || kind === null) return null
  return { kind, title, labels, series: drawn.slice(0, MOST_SERIES) }
}
function numbers(value: string): number[] {
  const listed = flowItems(value)
  if (listed === null) {
    const one = numberOf(value)
    return one === null ? [] : [one]
  }
  if (listed.some((written) => /^[[{]/u.test(written))) return []
  return listed.slice(0, MOST_POINTS).map((written) => numberOf(written) ?? 0)
}
