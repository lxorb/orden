import { closingTicks } from './fences'
import { attributeUrl, escapeAll } from './html'

const TICKS = /\\[!-/:-@[-`{-~]|`+/g
export function codeSpans(text: string): [number, number][] {
  const out: [number, number][] = []
  TICKS.lastIndex = text.includes('`') ? 0 : text.length
  for (let found = TICKS.exec(text); found; found = TICKS.exec(text)) {
    const run = found[0].length
    const close = found[0].startsWith('`') ? closingTicks(text, TICKS.lastIndex, run) : -1
    if (close === -1) continue
    TICKS.lastIndex = close + run
    out.push([found.index, close + run])
  }
  return out
}
export function codeAndWords(text: string): { code: boolean; text: string }[] {
  let at = 0
  const spans = codeSpans(text).flatMap(([from, to]) => {
    const words = { code: false, text: text.slice(at, from) }
    at = to
    return [words, { code: true, text: text.slice(from, to) }]
  })
  return [...spans, { code: false, text: text.slice(at) }].filter((one) => one.text)
}
export const wordsOnly = (text: string, change: (words: string) => string): string =>
  codeAndWords(text)
    .map((one) => (one.code ? one.text : change(one.text)))
    .join('')
export function inCode(code: readonly [number, number][], at: number): boolean {
  let low = 0
  let high = code.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((code[middle]?.[1] ?? 0) <= at) low = middle + 1
    else high = middle
  }
  return (code[low]?.[0] ?? Infinity) <= at
}
const NAME_CHARS = String.raw`\p{L}\p{M}\p{N}\p{Extended_Pictographic}`
export const TAG_NAME = String.raw`(?!\p{N}+(?![${NAME_CHARS}\-_/]))[${NAME_CHARS}][${NAME_CHARS}\-_/]*`
const NAME_AT = new RegExp(TAG_NAME, 'uy')
const HASH = '#'
const MARKS = '*_~='
const NAME = new RegExp(`^${TAG_NAME}$`, 'u')
export function opensTagAt(text: string, at: number): boolean {
  let start = at
  while (start > 0 && MARKS.includes(text.charAt(start - 1))) start--
  const before = text.charAt(start - 1)
  if (before === '' || /\s/u.test(before)) return true
  if (before === '(') return text.charAt(start - 2) !== ']'
  if (before === '|') return rowAt(text, start - 1)
  return false
}
export const opensTag = (before: string): boolean => opensTagAt(before, before.length)
const LEADING_SPACE = /\s*/y
const lastRow = { text: '', from: -1, to: -1, row: false }
function rowAt(text: string, at: number): boolean {
  if (lastRow.text === text && at >= lastRow.from && at <= lastRow.to) return lastRow.row
  const from = text.lastIndexOf('\n', at - 1) + 1
  const next = text.indexOf('\n', at)
  LEADING_SPACE.lastIndex = from
  LEADING_SPACE.exec(text)
  const first = Math.min(LEADING_SPACE.lastIndex, at)
  Object.assign(lastRow, {
    text,
    from,
    to: next === -1 ? text.length : next,
    row: text.charAt(first) === '|',
  })
  return lastRow.row
}
export function tagNameAt(text: string, at: number): string | null {
  if (text.charAt(at) !== HASH) return null
  NAME_AT.lastIndex = at + 1
  return NAME_AT.exec(text)?.[0] ?? null
}
export const isTagName = (name: string): boolean =>
  name !== '' && !/\/\/|\/$/.test(name) && tagAt(`#${name}`, 0) === name
export function tagAt(text: string, at: number): string | null {
  if (!opensTagAt(text, at)) return null
  return closedBy(tagNameAt(text, at), underscoresBefore(text, at))
}
function underscoresBefore(text: string, at: number): number {
  let count = 0
  while (text.charAt(at - count - 1) === '_') count++
  return count
}
function closedBy(name: string | null, underscores: number): string | null {
  if (name === null || underscores === 0) return name
  const close = '_'.repeat(underscores)
  if (!name.endsWith(close)) return name
  const cut = name.slice(0, -underscores)
  return NAME.test(cut) ? cut : null
}
export type TagHref = (tag: string) => string | null
export function tagDrawn(name: string, href?: TagHref): string {
  const said = `data-tag="${escapeAll(name)}"`
  const shown = escapeAll(`${HASH}${name}`)
  const target = href?.(name) ?? null
  return target === null
    ? `<span class="tag" ${said}>${shown}</span>`
    : `<a class="tag" href="${attributeUrl(target)}" ${said}>${shown}</a>`
}
