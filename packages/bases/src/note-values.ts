import { frontMatterBlock } from '@orden/markdown/front-matter'
import { type Property, readProperties } from '@orden/markdown/properties'
import { isMap, isNode, isScalar, isSeq, parse, parseDocument, type Range, type Scalar, visit } from 'yaml'
import { civil } from '@orden/markdown/days'
import { escaped, held, isPlain, mapped } from './plain'
import type { Value } from './types'

const WIKILINK = /^!?\[\[([^\]|#]*(?:#[^\]|]*)?)(?:\|([^\]]*))?\]\]$/
const DATE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/
const CORE = { schema: 'core' } as const
export function scalarValue(written: string): Value {
  const text = written.trim()
  if (text === '' || text === 'null' || text === '~') return null
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true'
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text)
  return stringValue(text)
}
function stringValue(written: string): Value {
  const text = written.trim()
  const [link, target = '', display] = WIKILINK.exec(text) ?? []
  if (link) return { kind: 'link', target: target.trim(), ...(display !== undefined && { display }) }
  const [, iso, time, zone] = DATE.exec(text) ?? []
  if (iso && civil(iso)) return { kind: 'date', iso, ...(time && { time }), ...(zone && { zone }) }
  return text
}
const readValue = (text: string, quoted: boolean | undefined): Value => (quoted ? stringValue(text) : scalarValue(text))
function propertyValue(property: Property): Value {
  const quoted = property.quotedItems ?? []
  if (property.kind === 'list') return property.items.map((item, at) => readValue(item, quoted[at]))
  if (property.kind !== 'map') return readValue(property.value, property.quoted)
  return Object.fromEntries(
    property.items.map((item, at) => {
      const colon = item.indexOf(':')
      return [item.slice(0, colon).trim(), readValue(item.slice(colon + 1), quoted[at])]
    }),
  )
}
function fromYaml(read: unknown): Value {
  if (typeof read === 'string') return stringValue(read)
  if (typeof read === 'number' || typeof read === 'boolean') return read
  if (Array.isArray(read)) return read.map(fromYaml)
  return isPlain(read) ? mapped(read, fromYaml) : null
}
function parsed(yaml: string): unknown {
  try {
    return parse(yaml, CORE)
  } catch {
    return undefined
  }
}
const readable = (yaml: string): string =>
  yaml
    .split('\n')
    .filter((line) => !/^[^\s#-]/.test(line) || /:(?:\s|$)/.test(line))
    .join('\n')
export function noteValues(text: string): Record<string, Value> {
  const source = text.startsWith('---') ? text : `---\n${text}${text.endsWith('\n') ? '' : '\n'}---\n`
  const rows = readProperties(source)
  if (rows) {
    const firsts = new Map<string, Property>()
    for (const row of rows) if (!firsts.has(row.key)) firsts.set(row.key, row)
    return mapped(Object.fromEntries(firsts), propertyValue)
  }
  const block = frontMatterBlock(source)
  if (!block) return {}
  const body = source.slice(block.body.from, block.body.to)
  const whole = parsed(body)
  const read = whole === undefined ? parsed(readable(body)) : whole
  return isPlain(read) ? mapped(read, fromYaml) : {}
}
const commented = (one: { comment?: string | null; commentBefore?: string | null }): boolean =>
  !!one.comment || !!one.commentBefore
const asWritten = (node: unknown): node is Scalar & { range: Range } =>
  isScalar(node) && !!node.range && ['PLAIN', 'QUOTE_DOUBLE', 'QUOTE_SINGLE'].includes(node.type ?? '')
export function listAsWritten(
  text: string,
  key: string,
): 'absent' | { from: number; to: number; property: Property } | null {
  const block = frontMatterBlock(text)
  if (!block) return 'absent'
  const body = text.slice(block.body.from, block.body.to)
  const whole = parsed(body)
  if (whole !== null && !isPlain(whole)) return null
  const read = whole ?? {}
  const spelled = key in read ? key : (Object.keys(read).find((one) => one.toLowerCase() === key.toLowerCase()) ?? key)
  const value = held(read, spelled)
  const opens = `(?<![^\\n])${escaped(spelled)}[ \\t]*:[^\\n]*`
  const [lines, another] = body.matchAll(new RegExp(`${opens}(?:\\n(?:[ \\t]|-(?=[ \\t\\r\\n]|$))[^\\n]*)*`, 'g'))
  if (!lines) return value === undefined ? 'absent' : null
  if (another) return null
  const from = block.body.from + lines.index
  const to = from + lines[0].replace(/\r$/, '').length
  const span = lines[0].replace(/\r(?=\n|$)/g, '')
  const document = parseDocument(span, CORE)
  let comments = commented(document) ? 1 : 0
  visit(document, (_, node) => {
    if (isNode(node) && commented(node)) comments++
  })
  if (document.errors.length || comments) return null
  const list = isMap(document.contents) ? document.contents.items[0]?.value : undefined
  const nodes: unknown[] = isSeq(list) ? list.items : isScalar(list) && list.value === null ? [] : [list ?? []].flat()
  if (!nodes.every(asWritten)) return null
  const said = [value ?? []].flat()
  if (JSON.stringify(nodes.map((one) => one.value)) !== JSON.stringify(said)) return null
  const writtenItems = nodes.map(({ range }) => span.slice(range[0], range[1]))
  const quotedItems = nodes.map(({ type }) => type !== 'PLAIN')
  const items = nodes.map((one, at) => (quotedItems[at] ? String(one.value) : (writtenItems[at] ?? '')))
  const quoted = quotedItems.includes(true) && { quotedItems, writtenItems }
  return { from, to, property: { key: spelled, kind: 'list', value: '', items, ...quoted, from, to } }
}
