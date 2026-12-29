import type { Wikilink } from '@orden/markdown'
import { decodeTarget, isPdfTarget, namesOnly } from '@orden/markdown/links'
import { type Env, type Note, type Shut, type Space, type SpaceFile } from '../../sync-server/src/api'
import {
  against,
  blobKey,
  fileNamed,
  filesByName,
  named,
  noteText,
  pictured,
  withoutMarkdown,
} from '../../sync-server-engine/src/api'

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
export async function publicText(env: Env, spaceId: string, note: Pick<Note, 'id' | 'hash' | 'kind'>): Promise<string> {
  if (note.kind !== 'file') return namesOnly(await noteText(env, spaceId, note))
  const object = await env.NOTES.get(blobKey(note.hash))
  return object ? namesOnly(await object.text()) : ''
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
function blobUrl(file: SpaceFile): string {
  const extension = /\.([a-z0-9]+)$/i.exec(file.path)?.[1]?.toLowerCase() ?? 'bin'
  return `/i/${file.hash}.${extension}`
}
export function pagesOf(listed: readonly Listed[]): Map<string, Listed> {
  return named(listed, (one) => nameOf(one.note.path))
}
export function filesOf(files: readonly SpaceFile[], shown?: ReadonlySet<SpaceFile>): Map<string, string> {
  return new Map(
    [...filesByName(files)]
      .filter(([, file]) => !shown || shown.has(file))
      .map(([name, file]) => [name, blobUrl(file)]),
  )
}
function pageUrl(around: Around, path: string): string | null {
  const page = around.pages.get(nameOf(path))
  return page ? `/p/${encodeURIComponent(page.slug)}` : null
}
export function linkTo(around: Around, target: string): string | null {
  if (!target) return null
  return isPdfTarget(target) ? (fileNamed(around.files, '', 'named', target) ?? null) : pageUrl(around, target)
}
export function resolvers(around: Around, from: string) {
  return {
    resolveLink: (link: Wikilink) => ({ href: link.target ? linkTo(around, link.target) : '' }),
    resolveNoteHref: (target: string) => {
      const written = decodeTarget(target.trim())
      if (!written) return null
      if (isPdfTarget(written)) return fileNamed(around.files, from, 'beside', written) ?? null
      const path = against(from, written)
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
  return pictured(around.files, from, written, plain)
}
