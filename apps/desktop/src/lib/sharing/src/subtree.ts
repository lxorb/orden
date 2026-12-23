import { folderOf, isMarkdownPath, nameOf, withoutExtension } from '../../platform/src/api'

const INDEX = /^_?index$/i
const slashes = (path: string) => path.replace(/\\/g, '/')
export function headsFolder(note: string): string | null {
  const path = slashes(note)
  if (!isMarkdownPath(path)) return null
  const folder = folderOf(path)
  if (!folder || folder === path) return null
  const name = withoutExtension(nameOf(path))
  return nameOf(folder) === name || INDEX.test(name) ? folder : null
}
export function covers(root: string, path: string, withFolder = headsFolder(root) !== null): boolean {
  const from = slashes(root)
  const to = slashes(path)
  return from === to || (withFolder && to.startsWith(`${folderOf(from)}/`))
}
