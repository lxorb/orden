import type { Wikilink } from '@orden/markdown'
import { decodeTarget, foldName, isPdfTarget } from '@orden/markdown/links'
import { type Env, type Note, type Shut, type Space, type SpaceFile } from '../../sync-server/src/api'
import { withoutMarkdown } from '../../sync-server-engine/src/api'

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
  pages: ReadonlyMap<string, Listed>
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
export function nameOf(path: string): string {
  return withoutMarkdown(path.replace(/\\/g, '/')).toLowerCase()
}
export function stemOf(path: string): string {
  return (
    withoutMarkdown(path)
      .replace(/\.(canvas|pages|base)$/i, '')
      .split('/')
      .pop() ?? path
  )
}
function named<T>(all: readonly T[], pathOf: (one: T) => string): Map<string, T> {
  const byName = new Map<string, T>()
  const ordered = all.map((one) => ({ one, parts: pathOf(one).split('/') }))
  for (const { one, parts } of ordered.sort((a, b) => b.parts.length - a.parts.length)) {
    for (let at = 0; at < parts.length; at++) byName.set(parts.slice(at).join('/'), one)
    byName.set(`/${parts.join('/')}`, one)
  }
  return byName
}
export function blobUrl(file: SpaceFile): string {
  const extension = /\.([a-z0-9]+)$/i.exec(file.path)?.[1]?.toLowerCase() ?? 'bin'
  return `/i/${file.hash}.${extension}`
}
export function pagesOf(listed: readonly Listed[]): Map<string, Listed> {
  return named(listed, (one) => nameOf(one.note.path))
}
export function filesOf(files: readonly SpaceFile[]): Map<string, string> {
  return new Map([...named(files, (file) => foldName(file.path))].map(([name, file]) => [name, blobUrl(file)]))
}
function pageUrl(around: Around, path: string): string | null {
  const page = around.pages.get(nameOf(path))
  return page ? `/p/${encodeURIComponent(page.slug)}` : null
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
    : pageUrl(around, target)
}
export function resolvers(around: Around, from: string) {
  return {
    resolveLink: (link: Wikilink) => ({ href: link.target ? linkTo(around, link.target) : '' }),
    resolveNoteHref: (target: string) => {
      const written = decodeTarget(target.trim())
      if (!written) return null
      const path = against(from, written)
      if (isPdfTarget(path)) return around.files.get(foldName(path)) ?? null
      return pageUrl(around, path) ?? pageUrl(around, written)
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
