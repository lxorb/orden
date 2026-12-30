import { endedWith } from './disk-names'
import { BREAK } from './fences'
import { frontMatterLines } from './front-matter-lines'
import { bareOf, headingMark, isNumbered, leadOf } from './lead'
import { rowsOf } from './links'

const RESERVED = [
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'CONIN$',
  'CONOUT$',
  ...Array.from('0123456789¹²³', (digit) => [`COM${digit}`, `LPT${digit}`]).flat(),
]
export function isReserved(name: string): boolean {
  const stem = (name.split('.')[0] ?? name).replace(/ +$/, '')
  return RESERVED.includes(stem.toUpperCase())
}
const OWN = /\.(md|markdown|mdown|mkd|canvas|pages|url|webloc|chat|base|term|application)$/i
export const shownName = (name: string): string => name.replace(OWN, '') || name
export const rowName = (name: string, isFolder: boolean): string => (isFolder ? name : shownName(name))
export const unturned = (words: string): string => words.replace(/\p{Bidi_Control}/gu, '')
interface Addressed {
  name?: string | null
  email?: string | null
}
export function addressed({ name, email }: Addressed): string {
  const chosen = name?.trim() ?? ''
  if (!email) return chosen
  return chosen ? `${email} (${chosen})` : email
}
export function endingOf(name: string): string | null {
  const own = OWN.exec(name)
  if (own) return own[0]
  const dot = name.lastIndexOf('.')
  return dot > 0 && /^[^\s.]+$/.test(name.slice(dot + 1)) ? name.slice(dot) : null
}
export function copyName(name: string, isFolder = false): string {
  const ending = (isFolder ? null : endingOf(name)) ?? ''
  const stem = name.slice(0, name.length - ending.length)
  return stem ? endedWith(stem, ` copy${ending}`) : `copy${ending}`
}
const MOST = 60
const LINES = 40
export const TITLE_CHARS = 2_000
export function titleFrom(lines: Iterable<string>): string | null {
  const taken: string[] = []
  for (const line of lines) {
    taken.push(line)
    if (taken.length >= LINES) break
  }
  let first: string | null = null
  for (const row of rowsOf(taken.join('\n'))) {
    if (row.matter || row.code?.fenced) continue
    const line = row.text.replace(/\r$/, '')
    const lead = leadOf(line)
    const words = (isNumbered(lead) ? line.slice(lead.indent) : bareOf(line)).trim()
    if (words && headingMark(line)) return words
    if (words && !BREAK.test(line)) first ??= words
  }
  return first
}
export function draftName(lines: Iterable<string>): string | null {
  const title = titleFrom(lines)
  if (title === null) return null
  const text = title.replace(/\s+/g, ' ').trim()
  return text ? Array.from(text).slice(0, MOST).join('') : null
}
export function nameFromContent(doc: string): string | null {
  const title = titleFrom(doc.split('\n'))
  return title === null ? null : nameFromTitle(title)
}
export function nameFromTitle(title: string): string | null {
  const text = title
    .replace(/[/\\\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  const cut = Array.from(text)
    .slice(0, MOST)
    .join('')
    .replace(/[.\s]+$/, '')
  return /[^\s.-]/.test(cut) ? cut : null
}
export const MOST_NAME = 200
const TOP_TITLE = /^# +(\S.*?)[ \t]*$/
export function bodyFor(name: string, text: string): string {
  const matter = frontMatterLines(text)
  const closed = matter ? text.indexOf('\n', matter.close) : -1
  let from = matter ? (closed === -1 ? text.length : closed + 1) : 0
  if (matter) from += /^(\s*\n)*/.exec(text.slice(from))?.[0].length ?? 0
  const end = text.indexOf('\n', from)
  const line = text.slice(from, end === -1 ? text.length : end).replace(/\r$/, '')
  if (TOP_TITLE.exec(line)?.[1] !== name) return text
  const after = end === -1 ? text.length : end + 1
  const blank = /^[ \t]*\r?\n/.exec(text.slice(after))?.[0].length ?? 0
  return text.slice(0, from) + text.slice(after + blank)
}
