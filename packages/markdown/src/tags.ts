import type { MarkedExtension, Tokens } from 'marked'
import { closingTicks } from './fences'
import { attributeUrl, escapeAll } from './html'

export const PUNCTUATION = /[!-/:-@[-`{-~]/
const TICKS = /`+/y
function ticksAt(text: string, at: number): string {
  TICKS.lastIndex = at
  return TICKS.exec(text)?.[0] ?? ''
}
export function codeAndWords(text: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = []
  let words = ''
  let at = 0
  while (at < text.length) {
    const char = text.charAt(at)
    if (char === '\\' && PUNCTUATION.test(text.charAt(at + 1))) {
      words += text.slice(at, at + 2)
      at += 2
      continue
    }
    if (char !== '`') {
      words += char
      at += 1
      continue
    }
    const run = ticksAt(text, at)
    const close = closingTicks(text, at + run.length, run.length)
    if (close === -1) {
      words += run
      at += run.length
      continue
    }
    if (words) out.push({ code: false, text: words })
    words = ''
    out.push({ code: true, text: text.slice(at, close + run.length) })
    at = close + run.length
  }
  if (words) out.push({ code: false, text: words })
  return out
}
export function codeSpans(text: string): [number, number][] {
  const out: [number, number][] = []
  let at = 0
  for (const one of codeAndWords(text)) {
    if (one.code) out.push([at, at + one.text.length])
    at += one.text.length
  }
  return out
}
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
export const hashtags = (href?: TagHref): MarkedExtension => ({
  extensions: [
    {
      name: 'hashtag',
      renderer(token: Tokens.Generic) {
        const name = String(token.name)
        const said = `data-tag="${escapeAll(name)}"`
        const shown = escapeAll(`${HASH}${name}`)
        const target = href?.(name) ?? null
        return target === null
          ? `<span class="tag" ${said}>${shown}</span>`
          : `<a class="tag" href="${attributeUrl(target)}" ${said}>${shown}</a>`
      },
    },
  ],
})
