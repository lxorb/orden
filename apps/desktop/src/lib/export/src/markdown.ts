import {
  decodeTarget,
  embedKind,
  embedWords,
  encodeTarget,
  findLinks,
  type FoundLink,
  isNoteTarget,
  type LinkKind,
  lines,
  shownText,
} from '@orden/markdown/links'
import { appliedEdits, type TextEdit } from '@orden/markdown/edits'
import { withCover } from '@orden/markdown/cover'
import { stripFrontMatter } from '@orden/markdown/front-matter'
import { matterEdits } from '@orden/markdown/matter-edits'
import { codeSpans, inCode } from '@orden/markdown/tags'

export type FileOf = (link: { kind: LinkKind; target: string }) => string | null
type Rename = (src: string) => string | null
export interface MarkdownOptions {
  link?: FileOf
  picture?: Rename
}
const BARE = String.raw`(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.|\([^\s()]*\))*\))*`
const TITLE = String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?`
const PICTURE = new RegExp(String.raw`!\[([^\]]*)\]\(\s*(<[^>]*>|${BARE})(${TITLE})\s*\)`, 'g')
const DEFINITION = new RegExp(String.raw`^([ >]*\[(?!\^)[^\]]+\]:[ \t]*)(<[^>]*>|[^\s<]\S*)(${TITLE})[ \t]*$`)
const IMG_SOURCE = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const STANDS_ALONE = /^(?:#{1,6}(?:\s|$)|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/
const NOWHERE = () => null
const addressOf = (path: string): string => encodeTarget(path).replace(/'/g, '%27')
function asLink(link: FoundLink, target: string): string {
  const fragment =
    link.block !== null ? `#^${encodeTarget(link.block)}` : link.heading ? `#${encodeTarget(link.heading)}` : ''
  return `[${shownText(link)}](${addressOf(target)}${fragment})`
}
const asSource = (path: string, written: string): string =>
  written.startsWith('<') || path.includes(' ') || !balanced(path) ? `<${path}>` : path
function balanced(path: string): boolean {
  let open = 0
  for (const one of path) {
    if (one === '(') open++
    if (one === ')' && --open < 0) return false
  }
  return open === 0
}
function unescaped(written: string): string {
  return written.replace(/\\([!-/:-@[-`{-~])/g, '$1')
}
function sourceEdit(written: string, from: number, rename: Rename): TextEdit | null {
  const bare = unescaped(written.startsWith('<') ? written.slice(1, -1) : written)
  const wanted = rename(bare)
  if (wanted === null || wanted === bare) return null
  return { from, to: from + written.length, insert: asSource(wanted, written) }
}
const bodyStart = (source: string) => source.length - stripFrontMatter(source).length
function spansByBlock(
  source: string,
  all: readonly { text: string; from: number; code: boolean }[],
): [number, number][] {
  const spans: [number, number][] = []
  let start = -1
  let stop = -1
  const end = () => {
    if (start < 0) return
    for (const [a, b] of codeSpans(source.slice(start, stop))) {
      spans.push([start + a, start + b])
    }
    start = -1
  }
  for (const { text, from, code } of all) {
    if (code || !text.trim()) {
      end()
    } else {
      if (start < 0) start = from
      stop = from + text.length
    }
  }
  end()
  return spans
}
function pictureEdits(source: string, rename: Rename, beside: Rename): TextEdit[] {
  const edits: TextEdit[] = []
  const body = bodyStart(source)
  let paragraph = false
  const all = [...lines(source)]
  const spans = spansByBlock(source, all)
  for (const { text: line, from: at, code } of all) {
    if (code || at < body) {
      paragraph = false
      continue
    }
    for (const match of line.matchAll(PICTURE)) {
      if (inCode(spans, at + match.index)) continue
      const written = match[2] ?? ''
      const past = (match[1]?.length ?? 0) + 4
      const from = at + match.index + match[0].indexOf(written, past)
      const edit = sourceEdit(written, from, rename)
      if (edit) edits.push(edit)
    }
    for (const match of line.matchAll(IMG_SOURCE)) {
      if (inCode(spans, at + match.index)) continue
      const written = match[1] ?? match[2] ?? ''
      const name = written.replaceAll('&quot;', '"').replaceAll('&amp;', '&')
      const wanted = beside(name)
      if (wanted === null || wanted === name) continue
      const from = at + match.index + match[0].length - written.length - 1
      const insert = wanted.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      edits.push({ from, to: from + written.length, insert })
    }
    const definition: RegExpExecArray | null = paragraph ? null : DEFINITION.exec(line)
    if (definition) {
      const from = at + (definition[1]?.length ?? 0)
      const edit = sourceEdit(definition[2] ?? '', from, rename)
      if (edit) edits.push(edit)
    }
    const words = line.replace(/^[ >]*/, '')
    paragraph = !definition && words !== '' && !STANDS_ALONE.test(words)
  }
  return edits
}
function mediaEmbed(link: FoundLink, target: string): string | null {
  const kind = embedKind(link.target)
  if (!link.embed || (kind !== 'image' && kind !== 'audio' && kind !== 'video')) return null
  const { alt: words } = embedWords(link.alias)
  return `![${words}](${addressOf(target)})`
}
function pictureEmbed(link: FoundLink, rename: Rename): string | null {
  if (!link.embed || embedKind(link.target) !== 'image') return null
  const wanted = rename(link.target)
  if (wanted === null) return null
  const { alt: words } = embedWords(link.alias)
  return `![${words}](${asSource(wanted, '')})`
}
function linksToFiles(source: string, link: FileOf, which: (link: FoundLink) => boolean): TextEdit[] {
  return findLinks(source).flatMap((found) => {
    const file = found.kind === 'markdown' && which(found) ? link(found) : null
    if (file === null || file === found.target) return []
    return [{ from: found.targetFrom, to: found.targetTo, insert: addressOf(file) }]
  })
}
export function linksWritten(source: string, link: FileOf = NOWHERE): string {
  const edits = linksToFiles(source, link, ({ embed, target }) => !embed && embedKind(target) !== 'image')
  return appliedEdits(source, matterEdits(source, edits))
}
export function toMarkdown(given: string, { link, picture }: MarkdownOptions = {}): string {
  const beside = (src: string) => {
    const target = decodeTarget(src)
    const file = isNoteTarget(src) ? (link?.({ kind: 'markdown', target }) ?? null) : null
    return picture?.(src) ?? (file === null || file === target ? null : addressOf(file))
  }
  const source = withCover(given, beside)
  const edits = pictureEdits(source, picture ?? NOWHERE, beside)
  const carried = new Set(edits.map((one) => one.from))
  const body = bodyStart(source)
  for (const found of findLinks(source)) {
    if (found.kind !== 'wikilink') continue
    const shown = picture && found.from >= body ? pictureEmbed(found, picture) : null
    const file = shown === null ? (link?.(found) ?? null) : null
    if (shown === null && (!link || (file === null && found.embed && embedKind(found.target) !== null))) continue
    const within = found.target === '' && (found.heading !== null || found.block !== null)
    const written =
      file !== null
        ? ((picture ? null : mediaEmbed(found, file)) ?? asLink(found, file))
        : within
          ? asLink(found, '')
          : shownText(found)
    edits.push({ from: found.from, to: found.to, insert: shown ?? written })
  }
  const free = ({ targetFrom: at }: FoundLink) => !carried.has(at) && !carried.has(at - 1)
  return appliedEdits(source, matterEdits(source, [...edits, ...linksToFiles(source, link ?? NOWHERE, free)]))
}
