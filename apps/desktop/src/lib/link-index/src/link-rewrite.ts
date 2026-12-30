import { COVER_KEY, withCover } from '@orden/markdown/cover'
import { frontMatterValue } from '@orden/markdown/front-matter'
import {
  decodeTarget,
  embedSize,
  encodeTarget,
  findLinks,
  foldName,
  type FoundLink,
  isNoteTarget,
  isTabFile,
  type LinkKind,
  wikilinkCannotName,
} from '@orden/markdown/links'
import { appliedEdits, type TextEdit as Edit } from '@orden/markdown/edits'
import { matterEdits } from '@orden/markdown/matter-edits'
import { formatLink } from '../../link-format/src/api'
import { shownName, folderOf, nameOf, relativePath } from '../../platform/src/api'

export interface Placed {
  path: string
  reaches: (written: string) => boolean
  shown?: string
  fromTop?: boolean
}
export interface Move {
  from: string
  to: string
}
export const rewriteLinks = (
  text: string,
  source: string,
  move: Move,
  points: (link: FoundLink) => boolean,
): string | null => retargetLinks(text, source, (link) => (points(link) ? move.to : null))
const LINKED = /^!?\[/
function coverRetargeted(text: string, source: string, to: (link: FoundLink) => string | Placed | null): string {
  if (LINKED.test(frontMatterValue(text, COVER_KEY) ?? '')) return text
  return withCover(text, (src) => {
    const at = { from: 0, to: 0, targetFrom: 0, targetTo: 0, line: 0, alias: null, heading: null, block: null }
    const link: FoundLink = { ...at, kind: 'markdown', embed: true, target: decodeTarget(src) }
    const there = isNoteTarget(src) ? to(link) : null
    return there === null ? null : targetFor(link, source, there)
  })
}
export function retargetLinks(
  text: string,
  source: string,
  to: (link: FoundLink) => string | Placed | null,
  loose = false,
): string | null {
  const edits: Edit[] = []
  for (const link of findLinks(text, loose)) {
    const there = to(link)
    if (there === null) continue
    const written = targetFor(link, source, there)
    if (link.kind === 'wikilink' && wikilinkCannotName(written)) {
      edits.push({ from: link.from, to: link.to, insert: asMarkdown(link, source, there) })
      continue
    }
    edits.push({ from: link.targetFrom, to: link.targetTo, insert: written })
    const shown = typeof there === 'string' ? undefined : there.shown
    if (shown !== undefined && link.kind === 'wikilink' && !link.embed && link.alias === null) {
      const at = link.to - 2
      const barred = text.slice(link.targetTo, at).includes('|')
      const bar = barred ? '' : inTableRow(text, link.from, link.to) ? '\\|' : '|'
      edits.push({ from: at, to: at, insert: `${bar}${shown}` })
    }
  }
  const linked = edits.length ? appliedEdits(text, matterEdits(text, edits)) : text
  const after = coverRetargeted(linked, source, to)
  return after === text ? null : after
}
const OTHER_WIKILINKS = /\[\[[^\]\n]*\]\]/g
export function inTableRow(text: string, from: number, to: number): boolean {
  const start = text.lastIndexOf('\n', from - 1) + 1
  const end = text.indexOf('\n', to)
  const around = text.slice(start, from) + text.slice(to, end === -1 ? undefined : end)
  return around.replace(OTHER_WIKILINKS, '').includes('|')
}
function asMarkdown(link: FoundLink, source: string, placed: string | Placed): string {
  const path = typeof placed === 'string' ? placed : placed.path
  const fragment = link.block === null ? link.heading : `^${link.block}`
  const said = link.embed || typeof placed === 'string' ? null : (placed.shown ?? null)
  const words = link.alias?.replace(/\\\|/g, '|') ?? said
  const shown = link.embed && embedSize(words) ? `|${words ?? ''}` : words
  return formatLink(
    {
      name: shownName(nameOf(path)),
      path,
      from: source,
      fragment,
      shown,
      embed: link.embed,
    },
    'relative',
  )
}
function targetFor(link: FoundLink, source: string, placed: string | Placed): string {
  const to = typeof placed === 'string' ? placed : placed.path
  if (link.kind === 'markdown') {
    if (link.target.startsWith('/')) return encodeTarget(`/${to}`)
    if (typeof placed !== 'string' && placed.fromTop && placed.reaches(to)) return encodeTarget(to)
    return encodeTarget(relativePath(folderOf(source), to))
  }
  const spelled = (path: string) =>
    shownName(link.target) === link.target && !isTabFile(shownName(path)) ? shownName(path) : path
  const fromTop = spelled(`/${to}`)
  const reaches = (written: string) => typeof placed === 'string' || placed.reaches(written)
  const parts = to.split('/')
  const first = link.target.startsWith('/') ? -1 : link.target.includes('/') ? 0 : parts.length - 1
  for (let from = first; from >= 0; from--) {
    const written = spelled(parts.slice(from).join('/'))
    if (reaches(written)) return written
  }
  return reaches(fromTop) ? fromTop : `/${to}`
}
export function stillReaches(
  source: string,
  link: { kind: LinkKind; target: string },
  there: string,
  folded: boolean,
): boolean {
  const spelled = (path: string) => {
    const plain = path.replace(/\\/g, '/').normalize('NFC')
    return folded ? foldName(plain) : plain
  }
  const ends = (path: string, written: string) => path === written || path.endsWith(`/${written}`)
  const at = spelled(there)
  if (link.kind === 'markdown') {
    const target = spelled(link.target)
    const parts = target.startsWith('/') ? [] : spelled(folderOf(source)).split('/').filter(Boolean)
    for (const part of target.split('/')) {
      if (part === '' || part === '.') continue
      if (part === '..' && !parts.pop()) return false
      if (part !== '..') parts.push(part)
    }
    return at === parts.join('/')
  }
  const written = spelled(link.target)
  if (written.startsWith('/')) {
    const whole = written.slice(1)
    return at === whole || shownName(at) === whole
  }
  return ends(at, written) || ends(shownName(at), written)
}
