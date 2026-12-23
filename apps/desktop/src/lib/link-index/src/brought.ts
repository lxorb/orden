import { type NoteRef, resolveNote, resolveRelative } from '@orden/editor'
import { foldName, type FoundLink, isTabFile, isWebTarget } from '@orden/markdown/links'
import { folderOf, isMarkdownPath, relativePath } from '../../platform/src/api'
import { retargetLinks } from './link-rewrite'
import { fileNamed, nothing } from './links.svelte'

interface Paths {
  notes: readonly NoteRef[]
  files: readonly string[]
}
const isNote = (path: string): boolean => isMarkdownPath(path) || isWebTarget(path)
export const pathsAs = (paths: readonly string[]): Paths => ({
  notes: paths.filter(isNote).map((path) => ({ path, name: '', headings: [], blocks: [], aliases: [] })),
  files: paths.filter((path) => !isNote(path)),
})
function reachedIn({ notes, files }: Paths, path: string, link: Pick<FoundLink, 'kind' | 'target'>): string | null {
  const index = { notes, files, path, read: nothing }
  const find = link.kind === 'markdown' ? resolveRelative : resolveNote
  return (isTabFile(link.target) ? null : find(index, link.target)?.path) ?? fileNamed(files, path, link)
}
interface Bringing {
  was: string
  now: string
  there: Paths
  here: Paths
  landed: ReadonlyMap<string, string>
  renamed: (path: string) => boolean
}
export function broughtLinks(text: string, { was, now, there, here, landed, renamed }: Bringing): string {
  const followed = retargetLinks(text, now, (link) => {
    const meant = link.target ? reachedIn(there, was, link) : null
    const at = meant === null ? undefined : landed.get(meant)
    if (meant === null || at === undefined) return null
    const reaches = (target: string) => reachedIn(here, now, { kind: link.kind, target }) === at
    if (link.kind === 'markdown') {
      const fromTop = foldName(link.target) === foldName(meant) && relativePath(folderOf(was), meant) !== meant
      return reaches(link.target) && (!fromTop || at === meant) ? null : { path: at, reaches, fromTop }
    }
    if (reaches(link.target)) return null
    const kept = !renamed(meant) && !link.target.startsWith('/') && link.heading === null && link.block === null
    return { path: at, reaches, ...(kept ? { shown: link.target } : {}) }
  })
  return followed ?? text
}
