import type { Wikilink } from '@orden/markdown'
import { decodeTarget, foldName, isPdfTarget } from '@orden/markdown/links'
import { type Env, type Note, type Shut, type Space, type SpaceFile } from '../../sync-server/src/api'

export interface Listed {
  note: Note
  slug: string
}
export interface Around {
  env: Env
  space: Space
  shut: Shut
  author: string | null
  listed: readonly Listed[]
  pages: ReadonlyMap<string, string>
  files: ReadonlyMap<string, string>
}
export interface Drawn {
  title: string
  body: string
  description?: string | undefined
  image?: string | undefined
  date?: string | undefined
  wide?: boolean
}
const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
export function isMarkdown(path: string): boolean {
  return MARKDOWN.test(path)
}
export function nameOf(path: string): string {
  return path.replace(/\\/g, '/').replace(MARKDOWN, '').toLowerCase()
}
export function stemOf(path: string): string {
  return (
    path
      .replace(MARKDOWN, '')
      .replace(/\.(canvas|pages|base)$/i, '')
      .split('/')
      .pop() ?? path
  )
}
function named(entries: readonly { path: string; url: string }[], name: (path: string) => string) {
  const byName = new Map<string, string>()
  const ordered = [...entries].sort((one, other) => other.path.split('/').length - one.path.split('/').length)
  for (const entry of ordered) {
    const whole = name(entry.path)
    const parts = whole.split('/')
    for (let at = 0; at < parts.length; at++) byName.set(parts.slice(at).join('/'), entry.url)
    byName.set(`/${whole}`, entry.url)
  }
  return byName
}
export function blobUrl(file: SpaceFile): string {
  const extension = /\.([a-z0-9]+)$/i.exec(file.path)?.[1]?.toLowerCase() ?? 'bin'
  return `/i/${file.hash}.${extension}`
}
export function pagesOf(listed: readonly Listed[]): Map<string, string> {
  return named(
    listed.map((one) => ({ path: one.note.path, url: `/p/${encodeURIComponent(one.slug)}` })),
    nameOf,
  )
}
export function filesOf(files: readonly SpaceFile[]): Map<string, string> {
  return named(
    files.map((file) => ({ path: file.path, url: blobUrl(file) })),
    foldName,
  )
}
function against(from: string, target: string): string {
  const out = from.replace(/\\/g, '/').split('/').slice(0, -1)
  for (const step of target.replace(/\\/g, '/').split('/')) {
    if (step === '' || step === '.') continue
    if (step === '..') out.pop()
    else out.push(step)
  }
  return out.join('/')
}
export function linkTo(around: Around, target: string): string | null {
  if (!target) return null
  return isPdfTarget(target)
    ? (around.files.get(foldName(target.replace(/\\/g, '/'))) ?? null)
    : (around.pages.get(nameOf(target)) ?? null)
}
export function resolvers(around: Around, from: string) {
  return {
    resolveLink: (link: Wikilink) => ({ href: link.target ? linkTo(around, link.target) : '' }),
    resolveNoteHref: (target: string) => {
      const written = decodeTarget(target.trim())
      if (!written) return null
      const path = against(from, written)
      if (isPdfTarget(path)) return around.files.get(foldName(path)) ?? null
      return around.pages.get(nameOf(path)) ?? around.pages.get(nameOf(written)) ?? null
    },
    resolvePicture: (src: string, wikilink: boolean) => pictureAt(around, src, from, wikilink) ?? src,
  }
}
export function pictureAt(
  around: Around,
  said: string | undefined,
  from = '',
  plain = /^!?\[\[/.test(said ?? ''),
): string | undefined {
  const written =
    said
      ?.replace(/^!?\[\[/, '')
      .replace(/\]\]$/, '')
      .split('|')[0]
      ?.trim() ?? ''
  if (!written) return undefined
  if (/^(https?:|data:)/i.test(written)) return written
  if (/^\/[^/]/.test(written)) return written
  const read = decodeTarget(written)
  for (const path of plain ? [written, read] : [read, written]) {
    const found =
      around.files.get(foldName(`/${against(from, path)}`)) ??
      around.files.get(foldName(path.replace(/\\/g, '/').replace(/^\/+/, '')))
    if (found) return found
  }
  return undefined
}
