import { baseUnder } from '@orden/bases'
import { ordenPath } from '@orden/markdown/disk-names'
import { appliedEdits, type TextEdit } from '@orden/markdown/edits'
import { frontMatterBlock } from '@orden/markdown/front-matter'
import { embedSize, endsAs, findLinks, foldName } from '@orden/markdown/links'
import { type LinkFormat, linkTo, linkWriting } from '../../link-format/src/api'
import { grouped, type Paths, type Written } from '../../link-index/src/api'
import { aboutIn, inTableRow, pathsAs, reachedIn, retargetLinks } from '../../link-index/src/late'
import { folderOf, isMarkdownPath, nameOf, withoutExtension } from '../../platform/src/api'
import type { FormatId } from './plan'

export interface Export {
  there: Paths
  here: Paths
  landed: ReadonlyMap<string, string>
  called: ReadonlyMap<string, Paths['notes']>
}
const calledAs = (path: string) => foldName(nameOf(withoutExtension(path)))
const noteOf = (path: string) => path.replace(/\.textbundle\/text\.[^./]+$/i, '.md')
export function exportOf(placed: readonly { source: { path: string }; to: string }[], format: FormatId): Export {
  const landed = new Map(placed.map(({ source, to }) => [noteOf(source.path), to]))
  for (const { source, to } of placed) {
    const path = noteOf(source.path)
    const note = isMarkdownPath(to) ? path.replace(/\.[^./]+$/, '.md') : path
    for (const name of [note, ordenPath(note)]) if (!landed.has(name)) landed.set(name, to)
  }
  const there = pathsAs([...landed.keys()])
  const spelled = format === 'markdown' ? [] : there.notes
  const called = grouped(spelled, ({ path }) => [calledAs(path)])
  return { there, here: pathsAs(placed.map(({ to }) => to)), landed, called }
}
const partsOf = (target: string) => target.split('/').filter((part) => part && !/^\.{1,2}$/.test(part))
function meantBy(all: Export, from: string, { kind, target }: Written): string | null {
  const { there, called } = all
  const parts = partsOf(target)
  const tries: Written[] = [
    { kind: /^\.{1,2}\//.test(target) ? 'markdown' : kind, target },
    { kind: 'wikilink', target: parts.join('/') },
    ...parts.slice(1).map((_, at): Written => ({ kind: 'wikilink', target: `/${parts.slice(at + 1).join('/')}` })),
  ]
  for (const one of tries) {
    const found = reachedIn(there, from, one)
    if (found === null) continue
    const said = withoutExtension(partsOf(one.target).join('/'))
    const spelt = endsAs(withoutExtension(found).normalize('NFC'), said.normalize('NFC'))
    if (spelt || !isMarkdownPath(found)) return found
    const twins = (called.get(calledAs(found)) ?? []).filter(({ path }) => endsAs(withoutExtension(path), said))
    return reachedIn({ notes: twins, files: [] }, from, one) ?? found
  }
  return isMarkdownPath(target) ? null : meantBy(all, from, { kind, target: `${target}.md` })
}
export function rewriteLinks(text: string, { was, now }: { was: string; now: string }, all: Export): string {
  const { here, landed } = all
  const followed = retargetLinks(
    text,
    now,
    (link) => {
      if (!link.target || (link.kind === 'markdown' && isAddress(text.slice(link.targetFrom, link.to)))) return null
      const beside = joined(folderOf(was), link.target)
      const held = /\.textbundle\//i.test(`${was}\n${beside}`) && beside !== was && landed.has(noteOf(beside))
      const meant = held ? noteOf(beside) : meantBy(all, noteOf(was), link)
      const path = meant === null ? undefined : landed.get(meant)
      if (meant === null || path === undefined) return null
      if (link.kind === 'markdown') return path
      const reaches = (target: string) => reachedIn(here, now, { kind: link.kind, target }) === path
      if (reaches(link.target)) return null
      const kept = nameOf(meant) === nameOf(path) && !link.target.includes('/')
      const whole = link.heading === null && link.block === null
      return { path, reaches, ...(kept && whole ? { shown: link.target } : {}) }
    },
    true,
  )
  return styled(followed ?? text, now, here)
}
function styled(text: string, from: string, here: Paths): string {
  const body = frontMatterBlock(text)?.close ?? 0
  const wiki = linkWriting() === 'wikilink'
  const edits: TextEdit[] = []
  for (const link of findLinks(text)) {
    const path = link.from < body || !link.target ? null : reachedIn(here, from, link)
    if (path === null) continue
    const { target, heading, block, embed } = link
    const words = link.alias ?? ''
    const said = link.kind === 'wikilink'
    if (said ? wiki || (embed && embedSize(words)) : !isMarkdownPath(path) || /[[\]\n]/.test(words)) continue
    if (!said && !text.startsWith('](', link.from + (embed ? 2 : 1) + words.length)) continue
    const about = isMarkdownPath(path) ? aboutIn(here, from, path) : { name: target }
    const name = foldName(about.name) === foldName(target) ? target : about.name
    const fragment = block === null ? heading : `^${block}`
    const write = (format?: LinkFormat) =>
      linkTo(name, words.replace(/\\\|/g, '|'), { ...about, path, from, fragment, embed }, format)
    const [made] = findLinks(write())
    const right = made && (made.kind === 'wikilink') === wiki && reachedIn(here, from, made) === path
    if (!said && (!right || name.startsWith('/'))) continue
    const written = right ? write() : write('relative')
    const insert = inTableRow(text, link.from, link.to) ? written.replace(/(?<!\\)\|/g, '\\|') : written
    edits.push({ from: link.from, to: link.to, insert })
  }
  return appliedEdits(text, edits)
}
export function canvasFollowed(bytes: Uint8Array, moved: ReadonlyMap<string, string>, under = ''): Uint8Array {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return bytes
  }
  const followed = text.replace(
    /("(?:file|background)"\s*:\s*)("(?:[^"\\]|\\.)*")/g,
    (whole, key: string, said: string) => {
      const was = jsonString(said) ?? ''
      const now = moved.get(was) ?? (under && isSpacePath(was) ? was : undefined)
      return now === undefined ? whole : `${key}${JSON.stringify(under ? `${under}/${now}` : now)}`
    },
  )
  return followed === text ? bytes : new TextEncoder().encode(followed)
}
export function baseFollowed(bytes: Uint8Array, under: string, moved?: (path: string) => string): Uint8Array {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return bytes
  }
  const followed = baseUnder(text, under, moved)
  return followed === text ? bytes : new TextEncoder().encode(followed)
}
const BASE_FENCE = /^(`{3,}|~{3,})[ \t]*base(?:[ \t][^\r\n]*)?\r?\n([\s\S]*?)^\1[`~]*[ \t]*\r?$/gm
export function basesFollowed(text: string, under: string, moved?: (path: string) => string): string {
  return text.replace(BASE_FENCE, (whole, _fence: string, yaml: string) => {
    const lines = yaml.replace(/\r\n/g, '\n')
    const followed = baseUnder(lines, under, moved)
    if (followed === lines) return whole
    return whole.replace(yaml, () => (lines === yaml ? followed : followed.replace(/\n/g, '\r\n')))
  })
}
export function isBase(path: string): boolean {
  return /\.base$/i.test(path)
}
function isSpacePath(path: string): boolean {
  return path !== '' && !/^[/\\]/.test(path) && !/^[a-z][a-z0-9+.-]*:/i.test(path)
}
function jsonString(said: string): string | null {
  try {
    const value: unknown = JSON.parse(said)
    return typeof value === 'string' ? value : null
  } catch {
    return null
  }
}
export function isCanvas(path: string): boolean {
  return /\.canvas$/i.test(path)
}
function isAddress(target: string): boolean {
  if (/^file:/i.test(target)) return false
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('//')
}
export function joined(folder: string, relative: string): string {
  const parts = folder ? folder.split('/') : []
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
