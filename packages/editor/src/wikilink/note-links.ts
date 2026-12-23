import { isAudioTarget, isImageTarget, isVideoTarget, type LinkKind } from '@orden/markdown/links'
import { about } from './complete'
import { type LinkWrite, type NoteIndex, resolveFile, shortestReaching } from './notes'

export function noteLinks(index: NoteIndex, paths: readonly string[], write: (target: LinkWrite) => string): string {
  return paths.map((path) => linkFor(index, path, write)).join('\n')
}
function linkFor(index: NoteIndex, path: string, write: (target: LinkWrite) => string): string {
  const note = index.notes.find((one) => one.path === path)
  if (note) return write(about(index, note))
  const file = index.files.includes(path)
  const shortest = (kind: LinkKind) => shortestReaching(path, (written) => resolveFile(index, written, kind) === path)
  const name = path.slice(path.lastIndexOf('/') + 1)
  const said = file ? shortest('wikilink') : name.replace(/\.[^.]+$/, '')
  const markdown = file ? shortest('markdown') : null
  const link = write({ name: said, markdown, path, from: index.path })
  const shown = isImageTarget(path) || isAudioTarget(path) || isVideoTarget(path)
  return file && shown ? `!${link}` : link
}
