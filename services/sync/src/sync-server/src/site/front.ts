import { chatOf } from '@orden/chats'
import { noteWithoutComments, withoutComments } from '@orden/markdown'
import { frontMatterValue, stripFrontMatter } from '@orden/markdown/front-matter'
import { objectIn } from '../body'

const LONGEST_SUMMARY = 300
const LONGEST: Record<keyof NoteFront, number> = {
  title: 400,
  description: 400,
  image: 400,
  date: 40,
  summary: LONGEST_SUMMARY,
  icon: 2048,
  tint: 64,
  only: 400,
}
const ONE_HEADING = /^ {0,3}#{1,6}[ \t]/
export interface NoteFront {
  title?: string
  description?: string
  image?: string
  date?: string
  summary?: string
  icon?: string
  tint?: string
  only?: string
}
function firstWords(source: string): string {
  let words = ''
  let fenced = false
  for (const line of stripFrontMatter(source).split(/\r?\n/)) {
    const said = line.trim()
    if (/^(```|~~~)/.test(said)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    if (!said || /^(#{1,6}\s|>|\||-{3,}|\*{3,}|!\[)/.test(said)) {
      if (words) break
      continue
    }
    words = words ? `${words} ${said}` : said
    if (words.length >= LONGEST_SUMMARY) break
  }
  return words
    .replace(/!?\[\[([^|\]]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
}
function onlyLine(written: string): string | undefined {
  const [first, ...more] = stripFrontMatter(written)
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
  if (first === undefined) return ''
  return !more.length && ONE_HEADING.test(first) ? first.slice(0, LONGEST.only) : undefined
}
function oneLine(value: string | null, longest: number): string | undefined {
  const said = value?.replace(/\s+/g, ' ').trim().slice(0, longest)
  return said === '' ? undefined : said
}
function whole(value: string | null, longest: number): string | undefined {
  const said = value?.trim()
  return said && said.length <= longest ? said : undefined
}
export function frontOf(written: string): NoteFront {
  const source = noteWithoutComments(written)
  const said = {
    title: oneLine(frontMatterValue(source, 'title'), LONGEST.title),
    description: oneLine(frontMatterValue(source, 'description'), LONGEST.description),
    image: oneLine(frontMatterValue(source, 'image') ?? frontMatterValue(source, 'cover'), LONGEST.image),
    date: oneLine(frontMatterValue(source, 'date'), LONGEST.date),
    summary: oneLine(firstWords(source), LONGEST.summary),
    icon: whole(frontMatterValue(written, 'icon'), LONGEST.icon),
    tint: whole(frontMatterValue(written, 'icon-color'), LONGEST.tint),
    only: onlyLine(written),
  }
  return Object.fromEntries(Object.entries(said).filter(([, value]) => value !== undefined))
}
export function readFront(raw: string | null): NoteFront {
  const held = objectIn(raw) ?? {}
  const front: NoteFront = {}
  for (const key of Object.keys(LONGEST) as (keyof NoteFront)[]) {
    const value = held[key]
    if (typeof value === 'string' && (value || key === 'only')) front[key] = value.slice(0, LONGEST[key])
  }
  if (front.summary !== undefined) front.summary = oneLine(withoutComments(front.summary), LONGEST_SUMMARY) ?? ''
  return front
}
export const FRONT_REV = 4
export function writeFront(source: string, whole = true): string {
  return JSON.stringify({ ...frontOf(source), ...(whole && { chat: chatOf(source)?.chat ?? null }) })
}
export const UNREAD_CHAT = "(path like '%.chat' and kind != 'file' and json_type(front, '$.chat') is null)"
