import { retargetLinks } from './link-rewrite'
import { type Rebasing, stillReaches } from './links.svelte'

export function rebased(text: string, { was, now, kept, read }: Rebasing): string | null {
  return retargetLinks(text, now, (link) => {
    const there = read(was, link)
    if (there === null || (kept !== null && (there === kept || there.startsWith(`${kept}/`)))) return null
    if (link.kind === 'markdown') return stillReaches(now, link, there, false) ? null : there
    const reaches = (written: string) => read(now, { kind: link.kind, target: written }) === there
    return reaches(link.target) ? null : { path: there, reaches }
  })
}
