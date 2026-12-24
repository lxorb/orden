const QUOTED = /^(["'])([\s\S]*)\1$/
export const isQuoted = (value: string): boolean => QUOTED.test(value.trim())
export function unquoted(value: string): string {
  const trimmed = value.trim()
  const found = QUOTED.exec(trimmed)
  if (!found) return trimmed
  const [, quote, inside = ''] = found
  if (quote === "'") return inside.replaceAll("''", "'")
  try {
    const read: unknown = JSON.parse(trimmed)
    return typeof read === 'string' ? read : inside
  } catch {
    return inside
  }
}
export function uncommented(value: string): string {
  let quote: string | null = null
  for (let at = 0; at < value.length; at++) {
    const char = value.charAt(at)
    if (quote !== null) {
      if (quote === '"' && char === '\\') at++
      else if (quote === "'" && char === "'" && value.charAt(at + 1) === "'") at++
      else if (char === quote) quote = null
    } else if (char === '#' && !value.charAt(at - 1).trim()) {
      return value.slice(0, at).trimEnd()
    } else if ((char === '"' || char === "'") && /(?:^|[[,])\s*$/.test(value.slice(0, at))) {
      quote = char
    }
  }
  return value
}
const FLOW = /^\[([\s\S]*)\]$/
export const flowItems = (value: string): string[] | null => writtenFlowItems(value)?.map(unquoted) ?? null
export function writtenFlowItems(value: string): string[] | null {
  const found = FLOW.exec(value.trim())
  if (!found) return null
  const inside = (found[1] ?? '').trim()
  return inside === '' ? [] : members(inside).map((one) => one.trim())
}
function members(inside: string): string[] {
  const out: string[] = []
  let start = 0
  let quote: string | null = null
  for (let at = 0; at < inside.length; at++) {
    const char = inside.charAt(at)
    if (quote === '"') {
      if (char === '\\') at++
      else if (char === '"') quote = null
      continue
    }
    if (quote === "'") {
      if (char === "'" && inside.charAt(at + 1) === "'") at++
      else if (char === "'") quote = null
      continue
    }
    if (char === ',') {
      out.push(inside.slice(start, at))
      start = at + 1
    } else if ((char === '"' || char === "'") && inside.slice(start, at).trim() === '') {
      quote = char
    }
  }
  if (out.length === 0 || inside.slice(start).trim() !== '') out.push(inside.slice(start))
  return out
}
const ITEM = /^[ \t]*-(?=[ \t]|\r?$)[ \t]*([^\n]*?)\r?$/
export function listItem(line: string): string | null {
  const written = writtenListItem(line)
  return written === null ? null : unquoted(written)
}
export function writtenListItem(line: string): string | null {
  const found = ITEM.exec(line)
  return found === null ? null : (found[1] ?? '').trim()
}
export const oneLine = (value: string): string => value.replace(/\s+/gu, ' ').trim()
const marked = (value: string): boolean => !value || /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) || /:\s|:$|\s#/.test(value)
const ambiguous = (value: string): boolean =>
  marked(value) ||
  /^(true|false|null|yes|no|on|off|~)$/i.test(value) ||
  /^[-+]?[\d._]+([eE][-+]?\d+)?$/.test(value) ||
  /^0x[\da-f_]+$|^0o[0-7_]+$|^0b[01_]+$|^[-+]?\.(inf|nan)$/i.test(value)
export function plainHolds(value: string, flow: boolean): boolean {
  const link = /^\[\[([^[\]\n]*)\]\]$/.exec(value)?.[1]
  const said = link ?? value
  if (link === undefined ? ambiguous(said) : marked(said)) return false
  return (link === undefined && !flow) || !/[,[\]{}]/.test(said)
}
export function quoted(value: string): string {
  const double = `"${value}"`
  return value.includes("'") && JSON.stringify(value) === double ? double : `'${value.replaceAll("'", "''")}'`
}
const NOT_IN_JSON: Readonly<Record<string, string>> = {
  '\\0': '\\u0000',
  '\\a': '\\u0007',
  '\\v': '\\u000b',
  '\\e': '\\u001b',
  '\\N': '\\u0085',
  '\\_': '\\u00a0',
  '\\L': '\\u2028',
  '\\P': '\\u2029',
  '\\ ': ' ',
  '\\\t': '\t',
}
export function quotedOnOneLine(quote: "'" | '"', inside: string): string {
  const double = quote === '"' ? inside : inside.replaceAll("''", "'").replace(/["\\]/g, '\\$&')
  const line = double.replace(
    /\\(?:x([\dA-Fa-f]{2})|U(00(?:0[\dA-Fa-f]|10)[\dA-Fa-f]{4})|[^\r\n])|\\?[ \t\r\n]+/g,
    (one, short?: string, long?: string) => {
      const code = short ?? long
      if (code) return JSON.stringify(String.fromCodePoint(parseInt(code, 16))).slice(1, -1)
      const breaks = one.split('\n').length - 1
      if (!breaks) return NOT_IN_JSON[one] ?? one
      return '\\n'.repeat(breaks - 1) || (one.startsWith('\\') ? '' : ' ')
    },
  )
  return `"${line}"`
}
export function scalar(value: string): string {
  const said = oneLine(value)
  return ambiguous(said) || /\s\S+\s.*[.!?…]$/u.test(said) ? quoted(said) : said
}
export function flowItem(value: string): string {
  const said = oneLine(value)
  return /[,[\]{}]/.test(said) || ambiguous(said) ? quoted(said) : said
}
export interface AsWritten {
  asWritten: string
}
export type Item = string | number | boolean | null | AsWritten
export type Value = Exclude<Item, null> | readonly Item[]
export function itemWritten(item: Item): string {
  if (typeof item === 'string' || (typeof item === 'number' && !Number.isFinite(item))) return flowItem(String(item))
  return item !== null && typeof item === 'object' ? item.asWritten : String(item)
}
const isList = (value: Value): value is readonly Item[] => Array.isArray(value)
export function valueWritten(value: Value): string {
  if (isList(value)) return `[${value.map(itemWritten).join(', ')}]`
  return typeof value === 'string' ? scalar(value) : itemWritten(value)
}
const SCALAR_OPENS = /(?:^\s*(?:-\s+)?|[:[,]\s*)$/
export interface ReadLine {
  text: string
  at: number[]
}
export function readInQuotes(line: string): ReadLine {
  let text = ''
  const at: number[] = []
  let quote: "'" | '"' | null = null
  let open = -1
  let held = ''
  let heldAt: number[] = []
  for (let index = 0; index < line.length; index++) {
    const character = line.charAt(index)
    if (quote === null) {
      if (character === '#' && (index === 0 || /\s/.test(line.charAt(index - 1)))) {
        for (let rest = index; rest < line.length; rest++) at.push(rest)
        text += line.slice(index)
        break
      }
      text += character
      at.push(index)
      if ((character === "'" || character === '"') && SCALAR_OPENS.test(line.slice(0, index))) {
        quote = character
        open = index
        held = ''
        heldAt = []
      }
      continue
    }
    const next = line.charAt(index + 1)
    if (quote === '"' && character === '\\' && next) {
      const plain = next === '"' || next === '\\' || next === '/'
      held += plain ? next : character + next
      heldAt.push(...(plain ? [index] : [index, index + 1]))
      index++
      continue
    }
    if (quote === "'" && character === "'" && next === "'") {
      held += "'"
      heldAt.push(index)
      index++
      continue
    }
    if (character === quote) {
      text += held + character
      at.push(...heldAt, index)
      quote = null
      continue
    }
    held += character
    heldAt.push(index)
  }
  if (quote !== null) {
    for (let rest = open + 1; rest < line.length; rest++) at.push(rest)
    text += line.slice(open + 1)
  }
  at.push(line.length)
  return { text, at }
}
