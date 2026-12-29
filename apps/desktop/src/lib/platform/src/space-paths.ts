import { isRecord, stored } from './stored'
import { endingOf } from '@orden/markdown/note-name'
import { LONGEST_PATH, staysInside } from '@orden/markdown/paths'
import { readDisk } from './on-disk'
import { isNative, joinPath, platform } from './tauri'
import { MARKDOWN } from './web-paths'

const folding = new Map<string, boolean>()
const foldsHere = () => ['windows', 'macos', 'ios'].includes(platform())
function steps(path: string): string[] {
  const out = path.split(/[\\/]+/)
  while (out.length > 1 && out.at(-1) === '') out.pop()
  return out
}
const PLAIN = /^[ -~]*$/
function caseless(name: string): string {
  if (PLAIN.test(name)) return name.toLowerCase()
  let out = ''
  for (const one of name) {
    const upper = one.toUpperCase()
    if (Array.from(upper).length !== 1) {
      out += one
      continue
    }
    const lower = upper.toLowerCase()
    out += Array.from(lower).length === 1 ? lower : upper
  }
  return out
}
function spelled(name: string, last: boolean): string {
  const one = name.normalize('NFC')
  if (!/[. ]$/.test(one) || platform() !== 'windows' || /^\.*$/.test(one)) return one
  return one.replace(last ? /[. ]+$/ : /\.$/, '')
}
function sameName(one: string, other: string, folds: () => boolean, last: boolean): boolean {
  if (one === other) return true
  const a = spelled(one, last)
  const b = spelled(other, last)
  return a === b || (caseless(a) === caseless(b) && folds())
}
export function foldsIn(path: string): boolean {
  for (const [root, folds] of folding) {
    if (holds(steps(root), steps(path), () => true)) return folds
  }
  return foldsHere()
}
const holds = (head: readonly string[], file: readonly string[], folds: () => boolean): boolean =>
  head.length <= file.length && head.every((one, at) => sameName(one, file[at] ?? '', folds, at === file.length - 1))
export function samePath(one: string | null | undefined, other: string | null | undefined, root?: string): boolean {
  if (one === other) return true
  if (one == null || other == null) return false
  const a = steps(one)
  const b = steps(other)
  return a.length === b.length && holds(a, b, () => foldsIn(root ?? one))
}
export function rootedAt<T extends { readonly root: string }>(
  spaces: Iterable<T>,
  root: string | null | undefined,
): T | undefined {
  for (const one of spaces) if (samePath(one.root, root)) return one
  return undefined
}
export function pathKeyAs(path: string, folds: boolean): string {
  const parts = steps(path)
  const key = parts.map((one, at) => spelled(one, at === parts.length - 1)).join('/')
  return folds ? caseless(key) : key
}
export const pathKey = (path: string, root?: string) => pathKeyAs(path, foldsIn(root ?? path))
export const pathKeys = (paths: Iterable<string>, root?: string) => new Set([...paths].map((one) => pathKey(one, root)))
export function sameSpelling(one: string, other: string): boolean {
  const a = steps(one)
  const b = steps(other)
  return a.length === b.length && holds(a, b, () => false)
}
const inward = (parts: readonly string[]) => (parts.includes('..') ? null : parts.join('/'))
export function within(folder: string, path: string, root?: string): string | null {
  if (!folder) return path.replace(/\\/g, '/')
  if (path.startsWith(folder) && !/[\\/]$/.test(folder)) {
    const rest = path.slice(folder.length)
    if (!rest || /^[\\/]/.test(rest)) return inward(rest.split(/[\\/]+/).filter(Boolean))
  }
  const head = steps(folder)
  const file = steps(path)
  return holds(head, file, () => foldsIn(root ?? folder)) ? inward(file.slice(head.length)) : null
}
export function movedTo(path: string, from: string, to: string, root?: string): string | null {
  const rest = within(from, path, root)
  if (rest === null) return null
  if (!rest) return to
  return to ? joinPath(to, rest) : rest
}
export async function askCase(root: string, files: readonly string[]): Promise<void> {
  if (!isNative || folding.has(root)) return
  const probe = files.find((path) => turned(nameOf(path)) !== nameOf(path))
  if (probe === undefined) return
  const other = joinPath(folderOf(probe), turned(nameOf(probe)))
  const { kind } = await readDisk('file_stamp', { path: other })
  if (kind !== 'unread') folding.set(root, kind === 'there')
}
const turned = (name: string) =>
  name.replace(/\p{L}/gu, (one) => (one === one.toLowerCase() ? one.toUpperCase() : one.toLowerCase()))
export function answeredCase(root: string, folds: boolean | null): void {
  if (folds === null) folding.delete(root)
  else folding.set(root, folds)
}
export const relativeTo = (root: string, path: string) => (root ? within(root, path) : null) ?? path.replace(/\\/g, '/')
export const spaceHolding = <Space extends { readonly root: string }>(
  spaces: readonly Space[],
  path: string,
): Space | null => spaces.find((one) => within(one.root, path) !== null) ?? null
export function spaceNamed<Space extends { readonly id: string; readonly name: string }>(
  spaces: readonly Space[],
  named: string,
): Space | undefined {
  const only = (is: (one: Space) => boolean) => {
    const [found, ...others] = spaces.filter(is)
    return others.length ? undefined : found
  }
  const folded = named.trim().toLowerCase()
  return (
    only((one) => one.id === named) ??
    only((one) => one.name === named) ??
    only((one) => one.name.toLowerCase() === folded)
  )
}
export function ownerOf(
  path: string | null,
  home: string | null,
  spaces: readonly { id: string; root: string }[],
): string | null {
  if (path === null) return home
  return spaceHolding(spaces, path)?.id ?? null
}
export const insideSpace = (root: string, relative: string) => joinPath(root, relative)
export function placesOf(file: string, notePath: string | null, root: string | null): string[] {
  if (!file) return []
  if (/^[/\\]/.test(file) || /^[A-Za-z]:/.test(file)) return [file]
  const folder = folderOf(notePath ?? '')
  const beside = notePath ? [folder ? joinPath(folder, file) : file] : []
  const found = new Set([...beside, ...(root ? [insideSpace(root, file)] : [])])
  return found.size ? [...found] : [file]
}
export const insideItsSpace = (path: string): boolean => !!path && path.length <= LONGEST_PATH && staysInside(path)
const cut = (path: string) => Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
export const placed = (path: string) => /^(?:[\\/]|[A-Za-z]:[\\/])/.test(path)
export const folderOf = (path: string) => path.slice(0, Math.max(0, cut(path)))
export const nameOf = (path: string) => path.slice(cut(path) + 1)
export const noteName = (relative: string) => nameOf(relative).replace(MARKDOWN, '')
export const withoutExtension = (relative: string) => relative.replace(MARKDOWN, '')
export const isHiddenPath = (relative: string) => relative.split('/').some((part) => part.startsWith('.'))
export const isMarkdownPath = (path: string) => MARKDOWN.test(path)
export const opensFromOutside = (path: string) => isMarkdownPath(path) || /\.(pdf|txt|html?)$/i.test(path)
export function notePath(named: string): string | null {
  if (isMarkdownPath(named)) return named
  const ending = endingOf(nameOf(named))
  if (ending !== null && !/^\.\d+$/.test(ending)) return null
  return `${named}.md`
}
export const isPicturePath = (path: string) => /\.(png|jpe?g|gif|webp|avif|svg|bmp|hei[cf])$/i.test(path)
export const isPictureFile = ({ type, name }: File) => type.startsWith('image/') || isPicturePath(name)
export function relativePath(fromFolder: string, to: string): string {
  const here = fromFolder ? fromFolder.split('/') : []
  const there = to.split('/')
  let shared = 0
  while (shared < here.length && shared < there.length - 1 && here[shared] === there[shared]) {
    shared++
  }
  const up = Array.from({ length: here.length - shared }, () => '..')
  return [...up, ...there.slice(shared)].join('/')
}
export const KEPT_HOME = '.orden'
export function keptShaped(root: string): boolean {
  const parts = steps(root.replace(/\\/g, '/'))
  const name = parts.at(-1)
  return parts.length > 2 && parts.at(-3) === KEPT_HOME && !!name && parts.at(-2) === name
}
export const filesOnDisk = (root: string): boolean => isNative && !keptShaped(root)
export function coveredBy(keys: ReadonlySet<string>, at: string): string | null {
  if (!keys.size) return null
  for (let path = at; ;) {
    if (keys.has(path)) return path
    const cut = path.lastIndexOf('/')
    if (cut === -1) return null
    path = path.slice(0, cut)
  }
}
const COPY_NAME = /^[0-9a-f]{64}(?:\.[0-9a-z]+)?$/i
export function isPictureCopy(path: string): boolean {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts.at(-2) === 'assets' && COPY_NAME.test(parts.at(-1) ?? '')
}
interface Listed {
  id: string
  name: string
  root: string
  removed?: string
}
export const SPACES_KEY = 'orden:spaces'
export const GONE_KEY = 'orden:spaces-gone'
export const MOST_GONE = 64
export function andAbove(path: string): string[] {
  const out = [path]
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) out.push(path.slice(0, at))
  return out
}
interface Gone extends Listed {
  who?: string
}
function listedIn(saved: unknown, alike: (one: Gone, held: Gone) => boolean): Gone[] {
  if (!Array.isArray(saved)) return []
  const out: Gone[] = []
  for (const one of saved) {
    if (!isRecord(one)) continue
    const { id, name, root, who, removed } = one
    if (typeof id !== 'string' || typeof name !== 'string' || typeof root !== 'string') continue
    const read = {
      ...{ id, name, root },
      ...(typeof who === 'string' ? { who } : {}),
      ...(typeof removed === 'string' ? { removed } : {}),
    }
    if (!out.some((held) => held.id === id || (samePath(held.root, root) && alike(read, held)))) out.push(read)
  }
  return out
}
export const spacesFrom = (saved: unknown): Listed[] => listedIn(saved, () => true)
export const goneFrom = (saved: unknown): Gone[] => listedIn(saved, (one, held) => one.who === held.who)
export const listedSpaceAt = (root: string): string | null =>
  [SPACES_KEY, GONE_KEY].flatMap((key) => spacesFrom(stored(key))).find((one) => samePath(one.root, root))?.id ?? null
export function spaceRelative(root: string, notePath: string, written: string): string | null {
  const folder = relativeTo(root, folderOf(notePath))
  if (folder.startsWith('/') || /^[a-z]:/i.test(folder)) return null
  const parts = folder ? folder.split('/') : []
  for (const step of written.split('/')) {
    if (!step || step === '.') continue
    if (step === '..') {
      if (!parts.length) return null
      parts.pop()
      continue
    }
    parts.push(step)
  }
  return parts.join('/')
}
