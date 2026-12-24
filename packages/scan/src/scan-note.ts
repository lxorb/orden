import { COVER_KEY } from '@orden/markdown/cover'
import { frontMatterList, frontMatterValue, stripFrontMatter } from '@orden/markdown/front-matter'
import { isHeading } from '@orden/markdown/lead'
import { blockIds, findLinks, headingsOf, headingText, type LinkKind, type Row, rowsOf } from '@orden/markdown/links'
import type { ScannedTask, Stamp } from '@orden/bases/scan'
import { tagsIn } from './search/tags'
import { readWebFile } from './shortcut'

export const ICON_KEY = 'icon'
export const ICON_COLOUR_KEY = 'icon-color'
interface ScannedLink {
  kind: LinkKind
  target: string
  heading: string | null
  block: string | null
  alias: string | null
  embed: boolean
  line: number
  text: string
}
export interface ScannedNote {
  path: string
  name: string
  headings: string[]
  blocks: string[]
  links: ScannedLink[]
  tags: string[]
  icon: string | null
  iconColor: string | null
  aliases: string[]
  url: string | null
  favicon?: string | null
  address?: string | null
  cover: string | null
  bare: boolean
  bases?: boolean
  front?: string | null
  tasks?: ScannedTask[]
  stamp?: Stamp | null
}
export interface SpaceLinks {
  notes: ScannedNote[]
  webs?: { path: string; words: string; stamp: Stamp | null }[]
  files: string[]
  away?: string[]
}
const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
const BASE_FENCE = /(?:^|\n)[ \t>]*(?:`{3,}|~{3,})[ \t]*base(?:\s|$)/
const CONTEXT = 200
export function scanNote(path: string, content: string, rows = rowsOf(content)): ScannedNote {
  const name = (path.split('/').pop() ?? path).replace(MARKDOWN, '')
  return {
    path,
    name,
    headings: headingsOf(rows),
    blocks: blockIds(rows).map((one) => one.id),
    tags: noteTags(content, rows),
    icon: frontMatterValue(content, ICON_KEY),
    iconColor: frontMatterValue(content, ICON_COLOUR_KEY),
    aliases: frontMatterList(content, 'aliases'),
    url: frontMatterValue(content, 'url'),
    favicon: null,
    address: null,
    cover: frontMatterValue(content, COVER_KEY),
    bare: saysNothing(content, name),
    ...(BASE_FENCE.test(content) ? { bases: true } : {}),
    links: findLinks(rows).map((link) => ({
      kind: link.kind,
      target: link.target,
      heading: link.heading,
      block: link.block,
      alias: link.alias,
      embed: link.embed,
      line: link.line,
      text: contextAt(content, link.from),
    })),
  }
}
export function scanShortcut(path: string, content: string): ScannedNote {
  const said = readWebFile(path, content)
  return {
    path,
    name: path.split('/').pop() ?? path,
    headings: [],
    blocks: [],
    tags: [],
    icon: said?.chosen ?? null,
    iconColor: said?.chosenColour ?? null,
    aliases: [],
    url: null,
    favicon: said?.icon ?? null,
    address: said?.url ?? null,
    cover: null,
    bare: false,
    links: [],
  }
}
const noteTags = (content: string, rows: Row[]): string[] => [
  ...new Set(tagsIn(content, rows).map((tag) => tag.slice(1).toLowerCase())),
]
function contextAt(text: string, at: number): string {
  const from = text.lastIndexOf('\n', at) + 1
  const end = text.indexOf('\n', at)
  return text
    .slice(from, end === -1 ? text.length : end)
    .trim()
    .slice(0, CONTEXT)
}
const loose = (words: string): string =>
  words
    .replace(/[<>:"/\\|?* -]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
export function saysNothing(content: string, name: string): boolean {
  const [first, ...rest] = stripFrontMatter(content)
    .split('\n')
    .filter((line) => line.trim() !== '')
  if (first === undefined) return true
  return rest.length === 0 && isHeading(first) && loose(name) !== '' && loose(headingText(first)) === loose(name)
}
