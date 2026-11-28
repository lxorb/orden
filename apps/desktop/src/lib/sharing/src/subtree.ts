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
export function covers(root: string, path: string): boolean {
  const from = slashes(root)
  const to = slashes(path)
  if (from === to) return true
  const folder = headsFolder(from)
  return folder !== null && to.startsWith(`${folder}/`)
}
export function coveringRoots(path: string, roots: readonly string[]): string[] {
  return roots.filter((root) => covers(root, path))
}
export function subnotesOf(root: string, paths: readonly string[]): string[] {
  return paths.filter((one) => one !== root && covers(root, one))
}
