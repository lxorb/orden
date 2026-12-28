import { type FrontMatterRow, oneLine, writeFrontMatter } from './front-matter'
import { headingMark } from './lead'
import { asWords } from './words'

export interface ClipOrigin {
  kind: 'page' | 'selection' | 'link'
  url: string
  title: string
  tags: string[]
}
const LONGEST_TITLE = 300
const UNTITLED = 'Untitled'
const clipTitle = (title: string): string => oneLine(title).slice(0, LONGEST_TITLE).trim() || UNTITLED
function clipFrontMatter(origin: ClipOrigin, clipped: Date, more: readonly FrontMatterRow[] = []): string {
  return writeFrontMatter([
    ['source', origin.url],
    ['title', origin.title],
    ['clipped', clipped.toISOString()],
    ['tags', origin.tags],
    ...more,
  ])
}
function withoutRepeatedTitle(markdown: string, title: string): string {
  const first = markdown.split('\n', 1)[0] ?? ''
  const mark = headingMark(first)
  const said = first.slice(mark.length).trim().replace(/\\(.)/g, '$1')
  return mark && mark.trim().length <= 2 && said === title ? markdown.slice(first.length).trimStart() : markdown
}
export function clipNoteText(
  origin: ClipOrigin,
  markdown: string,
  clipped: Date,
  more: readonly FrontMatterRow[] = [],
): string {
  const title = clipTitle(origin.title)
  const words = markdown.trim()
  const body = origin.kind === 'link' || words === '' ? `<${origin.url}>` : withoutRepeatedTitle(words, title)
  return `${clipFrontMatter({ ...origin, title }, clipped, more)}\n\n# ${asWords(title)}\n\n${body}\n`
}
