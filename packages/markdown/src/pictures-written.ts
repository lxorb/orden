import { appliedEdits, type TextEdit } from './edits'
import { frontMatterBlock } from './front-matter'
import { attributesIn } from './html'
import { decodeTarget, embedKind, embedWords, encodeTarget, findLinks } from './links'
import { pageParser } from './marks'

interface PictureLink {
  target: string
  from: number
  to: number
  written: 'markdown' | 'wikilink' | 'tag'
  alt: string
}
type PictureSource =
  { kind: 'kept'; hash: string } | { kind: 'remote' } | { kind: 'data'; type: string } | { kind: 'local'; path: string }
const KEPT =
  /^(?:(?:https?:)?\/\/(?:www\.|api\.)?(?:nibeditor\.com|orden\.so))?\/i\/([\da-f]{64})(?:\.\w+)?(?:[?#].*)?$/i
const COPY = /(?:^|\/)([\da-f]{64})\.[a-z\d]{1,5}$/i
const AFAR = /^(?:[a-z][\w+.-]*:|\/\/)/i
const DATA = /^data:(image\/[\w.+-]+)[;,]/i
const DRIVE = /^[a-z]:[\\/]/i
const HTML = /^(?:HTMLTag|HTMLBlock|CommentBlock)$/
const COMMENT = /<!--[^]*?(?:-->|$)/g
const TAG = /<img\b[^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*>/gi
export function pictureSource(target: string): PictureSource {
  const read = target.trim()
  const kept = KEPT.exec(read)?.[1]
  if (kept) return { kind: 'kept', hash: kept.toLowerCase() }
  const data = DATA.exec(read)?.[1]
  if (data) return { kind: 'data', type: data.toLowerCase() }
  if (AFAR.test(read) && !DRIVE.test(read)) return { kind: 'remote' }
  const copy = COPY.exec(read)?.[1]
  if (copy) return { kind: 'kept', hash: copy.toLowerCase() }
  return { kind: 'local', path: read }
}
function picturish(target: string): boolean {
  const source = pictureSource(target)
  return source.kind === 'kept' || source.kind === 'data' || embedKind(target.split(/[?#]/)[0] ?? '') === 'image'
}
export function pictureLinks(text: string): PictureLink[] {
  const body = frontMatterBlock(text)?.to ?? 0
  const found: PictureLink[] = []
  for (const link of findLinks(text, true)) {
    if (!link.embed || link.from < body || !picturish(link.target)) continue
    if (link.kind === 'wikilink') {
      const { alt } = embedWords(link.alias)
      found.push({ target: link.target, from: link.from, to: link.to, written: 'wikilink', alt })
    } else {
      found.push({ target: link.target, from: link.targetFrom, to: link.targetTo, written: 'markdown', alt: '' })
    }
  }
  const tagsIn = (markup: string, at: number) => {
    const shown = markup.replace(COMMENT, (one) => ' '.repeat(one.length))
    for (const tag of shown.matchAll(TAG)) {
      const src = attributesIn(tag[0]).get('src')
      if (!src?.written || !picturish(src.written)) continue
      const to = at + tag.index + src.to
      found.push({ target: decodeTarget(src.written), from: to - src.written.length, to, written: 'tag', alt: '' })
    }
  }
  const page = text.slice(body)
  if (/<img\b/i.test(page))
    pageParser.parse(page).iterate({
      enter: ({ name, from, to, node }) => {
        if (HTML.test(name)) tagsIn(page.slice(from, to), body + from)
        return name !== 'Image' || !node.getChild('URL')
      },
    })
  return found.sort((one, other) => one.from - other.from)
}
function writtenOver(link: PictureLink, address: string): string {
  if (link.written === 'tag') return address.replace(/"/g, '%22')
  if (link.written === 'markdown') return encodeTarget(address)
  return `![${link.alt.replace(/[\\[\]]/g, '\\$&')}](${encodeTarget(address)})`
}
export const pictureEdits = (text: string, moved: ReadonlyMap<string, string>): TextEdit[] =>
  pictureLinks(text).flatMap((link) => {
    const address = moved.get(link.target)
    return address === undefined ? [] : [{ from: link.from, to: link.to, insert: writtenOver(link, address) }]
  })
export const picturesMoved = (text: string, moved: ReadonlyMap<string, string>): string =>
  appliedEdits(text, pictureEdits(text, moved))
const pixels = (value?: number): string => (value !== undefined && value > 0 ? String(Math.round(value)) : '')
export function pictureWritten(target: string, alt = '', width?: number, height?: number): string {
  const words = alt
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\[\]]/g, '\\$&')
  const wide = pixels(width)
  const size = wide ? `|${wide}${pixels(height) ? `x${pixels(height)}` : ''}` : ''
  return `![${words}${size}](${encodeTarget(target)})`
}
export const pictureName = (target: string): string => target.split(/[\\/]/).at(-1)?.split(/[?#]/)[0] ?? target
