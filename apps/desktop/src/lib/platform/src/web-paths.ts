import { isReserved } from '@orden/markdown/note-name'

export const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
const NORMAL = /^(?:\/(?!\.{1,2}(?:\/|$))[^\\/]+)+$/
export function normalise(path: string): string {
  if (NORMAL.test(path)) return path
  const parts = path
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '.' || part === '') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return `/${out.join('/')}`
}
export function basename(path: string): string {
  const at = normalise(path)
  return at.slice(at.lastIndexOf('/') + 1)
}
export function parent(path: string): string {
  const at = normalise(path)
  return at.slice(0, at.lastIndexOf('/')) || '/'
}
export const join = (dir: string, name: string): string => normalise(`${normalise(dir)}/${name}`)
export function hiddenUnder(root: string, path: string): boolean {
  const base = normalise(root)
  const at = normalise(path)
  const inside = base === '/' ? at.slice(1) : at.slice(base.length + 1)
  return inside.split('/').some((part) => part.startsWith('.'))
}
export function under(root: string, path: string): boolean {
  const base = normalise(root)
  return base === '/' || normalise(path).startsWith(`${base}/`)
}
export const isMarkdown = (path: string): boolean => MARKDOWN.test(path)
export const isPdf = (path: string): boolean => /\.pdf$/i.test(path)
export const isCanvas = (path: string): boolean => /\.canvas$/i.test(path)
export const isPages = (path: string): boolean => /\.pages$/i.test(path)
export function spaceOf(path: string): string {
  const segment = normalise(path).split('/')[1]
  return segment ? `/${segment}` : '/'
}
export function safeName(input: string): string | null {
  const ends = /^[.\p{White_Space}]+|[.\p{White_Space}]+$/gu
  const cleaned = input
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
    .split(/\p{White_Space}+/u)
    .filter(Boolean)
    .join(' ')
    .replace(ends, '')
  let cut = ''
  for (const letter of Array.from(cleaned).slice(0, 64)) {
    if (new TextEncoder().encode(cut + letter).byteLength > 200) break
    cut += letter
  }
  cut = cut.replace(ends, '')
  return isReserved(cut) ? `${cut} space` : cut || null
}
