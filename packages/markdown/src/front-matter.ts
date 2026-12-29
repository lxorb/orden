import { endingOf, oneEdit, type TextEdit } from './edits'
import { frontMatterLines, isKeyLine, valueEnd } from './front-matter-lines'
import { wholeUnits } from './matter'
import { flowItems, listItem, scalar, uncommented, unquoted, type Value, valueWritten, writtenListItem } from './yaml'

export { oneLine } from './yaml'
export interface FrontMatterBlock {
  from: number
  to: number
  body: { from: number; to: number }
  close: number
  indent: string
}
export interface KeyLine {
  name: string
  from: number
  to: number
  ends: number
  value: { from: number; to: number }
}
const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#-][^\n]*?)[ \t]*:(?=\s|$)/
const NAME = /^(?![\s#\-?:,[\]{}&*!|>'"%@`])(?!.*:(?:\s|$))(?!.*\s#)[^\p{Cc}\p{Zl}\p{Zp}]+(?<!\s)$/u
const depthOf = (line: string): number => line.length - line.replace(/^[ \t]+/, '').length
export const isPropertyName = (name: string): boolean => NAME.test(name) && isKeyLine(`${name}: x`)
const keyWritten = (key: string): string => (isKeyLine(`${key}: x`) ? key : JSON.stringify(key))
export function frontMatterBlock(source: string): FrontMatterBlock | null {
  const lines = frontMatterLines(source)
  if (!lines) return null
  const end = source.indexOf('\n', lines.close)
  return {
    from: lines.from,
    to: end === -1 ? source.length : end + 1,
    body: { from: lines.body, to: lines.close },
    close: lines.close,
    indent: lines.indent,
  }
}
export type FrontMatterRow = readonly [key: string, value: string | number | boolean | readonly string[]]
export function writeFrontMatter(rows: readonly FrontMatterRow[]): string {
  if (!rows.length) return ''
  const said = rows.map(([key, value]) => `${keyWritten(key)}: ${valueWritten(value)}`)
  return `---\n${said.join('\n')}\n---`
}
export function frontMatter(source: string): string | null {
  const block = frontMatterBlock(source)
  if (!block) return null
  return source.slice(block.body.from, block.body.to).replace(/\r?\n$/, '')
}
export function stripFrontMatter(source: string): string {
  const block = frontMatterBlock(source)
  return block ? source.slice(block.to) : source
}
export interface Matter {
  source: string
  block: FrontMatterBlock | null
  lines: readonly KeyLine[]
}
export function matterOf(source: string): Matter {
  const block = frontMatterBlock(source)
  return { source, block, lines: block ? Array.from(keyLines(source, block)) : [] }
}
export function frontMatterList(note: string | Matter, key: string): string[] {
  const { source, block, lines } = typeof note === 'string' ? matterOf(note) : note
  const line = keyNamed(lines, key)
  if (!block || !line) return []
  const value = source.slice(line.value.from, line.value.to).trim()
  if (line.ends > line.to) {
    const joined = source
      .slice(line.value.from, line.ends)
      .split('\n')
      .map((one) => uncommented(one.trim()))
      .join(' ')
    return (flowItems(joined) ?? [unquoted(joined)]).filter(Boolean)
  }
  if (value) return (flowItems(value) ?? [unquoted(value)]).filter(Boolean)
  const out: string[] = []
  let at = line.to + 1
  while (at < block.body.to) {
    const text = source.slice(at, source.indexOf('\n', at))
    at += text.length + 1
    if (!text.trim() || text.trim().startsWith('#')) continue
    const item = writtenListItem(text)
    if (item === null) break
    out.push(unquoted(uncommented(item)))
  }
  return out.filter(Boolean)
}
export function frontMatterValue(note: string | Matter, key: string): string | null {
  const { source, lines } = typeof note === 'string' ? matterOf(note) : note
  const line = keyNamed(lines, key)
  return line ? unquoted(source.slice(line.value.from, line.value.to).trim()) || null : null
}
export const frontMatterKeys = (source: string): string[] => matterOf(source).lines.map((line) => line.name)
const MOST_UNCLOSED = 50
export function* keyLines(source: string, block: FrontMatterBlock): Generator<KeyLine> {
  let unclosed = 0
  let at = block.body.from
  while (at < block.body.to) {
    const line = at
    const stop = source.indexOf('\n', line)
    const text = source.slice(line, stop)
    at = stop + 1
    const lead = depthOf(text)
    const found = lead > block.indent.length ? null : KEY.exec(text.slice(lead))
    if (!found) continue
    const from = line + lead + found[0].length
    const to = from + uncommented(source.slice(from, stop)).length
    const closes = unclosed < MOST_UNCLOSED ? valueEnd(source, from, block.body.to) : stop
    if (closes === -1) unclosed++
    const ends = closes === -1 ? stop : closes
    at = ends + 1
    yield { name: unquoted(found[1] ?? ''), from: line, to: stop, ends, value: { from, to } }
  }
}
const keyLine = (source: string, block: FrontMatterBlock, key: string): KeyLine | null =>
  keyNamed(keyLines(source, block), key)
function keyNamed(lines: Iterable<KeyLine>, key: string): KeyLine | null {
  let other: KeyLine | null = null
  for (const line of lines) {
    if (line.name === key) return line
    if (line.name.toLowerCase() === key.toLowerCase()) other ??= line
  }
  return other
}
export function frontMatterEdits(source: string, keys: readonly (readonly [string, Value | null])[]): TextEdit | null {
  let after = source
  for (const [key, value] of keys) {
    const edit = frontMatterEdit(after, key, value)
    if (edit) after = after.slice(0, edit.from) + edit.insert + after.slice(edit.to)
  }
  return oneEdit(source, after)
}
export function frontMatterEntry(source: string, key: string, indent = ''): string | null {
  const block = frontMatterBlock(source)
  const found = block && keyLine(source, block, key)
  if (!block || !found) return null
  const line = withUnder(source, block, found)
  return source
    .slice(line.from, cutTo(source, line))
    .split('\n')
    .map((one) => {
      if (!one.startsWith(block.indent)) return one.trim() ? one : one.replace(/[ \t]+/, '')
      const said = one.slice(block.indent.length)
      return said.trim() ? indent + said : said
    })
    .join('\n')
}
export function frontMatterEdit(source: string, key: string, said: Value | null): TextEdit | null {
  const edit = keyEdit(source, key, said)
  return edit && (wholeUnits(source, [edit])[0] ?? null)
}
function keyEdit(source: string, key: string, said: Value | null): TextEdit | null {
  const value = said === null ? null : valueWritten(said)
  const nl = endingOf(source)
  const block = frontMatterBlock(source)
  if (!block) {
    if (value === null) return null
    return { from: 0, to: 0, insert: `---${nl}${keyWritten(key)}: ${value}${nl}---${nl}` }
  }
  const found = keyLine(source, block, key)
  const line = found && withUnder(source, block, found)
  if (value === null) {
    if (!line) return null
    const rest = source.slice(block.body.from, line.from) + source.slice(cutTo(source, line), block.body.to)
    if (!rest.trim()) return { from: block.from, to: blankAfter(source, block.to), insert: '' }
    const to = cutTo(source, line)
    const left = frontMatterBlock(source.slice(0, line.from) + source.slice(to))
    if (left?.close !== block.close - (to - line.from)) {
      const end = source[line.value.to - 1] === '\r' ? line.value.to - 1 : line.value.to
      return source.slice(line.value.from, end).trim() ? { from: line.value.from, to: end, insert: '' } : null
    }
    return { from: line.from, to, insert: '' }
  }
  if (line) {
    const said = source.slice(line.value.from, line.value.to).trim()
    if (readAs(said) === readAs(value)) return null
    const to = source[line.value.to - 1] === '\r' ? line.value.to - 1 : line.value.to
    return { from: line.value.from, to, insert: ` ${value}` }
  }
  const insert = `${block.indent}${keyWritten(key)}: ${value}${nl}`
  const after = frontMatterBlock(source.slice(0, block.close) + insert + source.slice(block.close))
  return after?.close === block.close + insert.length ? { from: block.close, to: block.close, insert } : null
}
function readAs(value: string): string {
  const said = value.trim()
  const words = unquoted(said)
  return words !== said || scalar(said) === said ? `words ${words}` : `bare ${said}`
}
function withUnder(source: string, block: FrontMatterBlock, line: KeyLine): KeyLine {
  let to = line.ends
  let at = to
  while (at + 1 < block.body.to) {
    const stop = source.indexOf('\n', at + 1)
    const text = source.slice(at + 1, stop).trimEnd()
    if (text && depthOf(text) <= block.indent.length && listItem(text) === null) break
    at = stop
    if (text) to = stop
  }
  return to === line.to ? line : { ...line, to, value: { ...line.value, to } }
}
const cutTo = (source: string, line: KeyLine): number =>
  source.startsWith('\r\n', line.to) ? line.to + 2 : Math.min(line.to + 1, source.length)
function blankAfter(source: string, at: number): number {
  let over = at
  for (;;) {
    if (source.startsWith('\r\n', over)) over += 2
    else if (source.startsWith('\n', over)) over += 1
    else return over
  }
}
export function frontOf(content: string): string | null {
  const block = frontMatterBlock(content)
  return block ? content.slice(block.body.from, block.body.to).replace(/\r?\n$/, '') : null
}
