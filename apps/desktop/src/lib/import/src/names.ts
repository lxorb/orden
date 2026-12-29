import { headingMark } from '@orden/markdown/lead'
import { encodeTarget, wikilinkCannotName } from '@orden/markdown/links'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { freePath, withoutForbidden } from '@orden/markdown/paths'
import { endedWith, ordenName } from '@orden/markdown/disk-names'
import { isMarkdownPath } from '../../platform/src/api'

const LONGEST = 96
const LEADING_DOTS = /^\.+ *(?=.)/
const NOTION_ID = /[ -][0-9a-f]{32}$/i
export function looksLikePapers(paths: readonly string[]): boolean {
  const picked = paths.filter((one) => !isHousekeeping(one))
  return picked.length > 0 && picked.every((one) => /\.pdf$/i.test(one))
}
export const isNoteFile = (path: string): boolean => isMarkdownPath(path) || /\.txt$/i.test(path)
export const HTML = /\.(html?|xhtml)$/i
const readable = (name: string) => isNoteFile(name) || HTML.test(name) || /\.textbundle$/i.test(name)
export const isHidden = (path: string): boolean =>
  path.split('/').some((part) => part.startsWith('.') && !readable(part.slice(1)))
export function safeName(title: string, extension = '.md'): string {
  const one = withoutForbidden(title.replace(/\s+/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+$/, '')
    .replace(LEADING_DOTS, '_')
  const fits = endedWith(Array.from(one).slice(0, LONGEST).join(''), extension)
  return fits.slice(0, fits.length - extension.length).trimEnd() || 'Untitled'
}
export function keptName(name: string, extension = ''): string {
  const own = extension ? (/[. ]*$/.exec(name)?.[0] ?? '') : ''
  const lead = /^ */.exec(name)?.[0] ?? ''
  const freed = withoutForbidden(name.slice(lead.length, name.length - own.length))
  const rest = `${lead}${freed.trimStart()}`
  const one = extension ? `${rest.trimEnd()}${own}` : rest.trimEnd()
  return one.trim() ? one.replace(LEADING_DOTS, '_') : 'Untitled'
}
export function safeNames(steps: readonly string[], extension?: string): string {
  const said = steps.filter((one) => one.trim())
  return (said.length ? said : ['']).map((one) => safeName(one, extension)).join('/')
}
export function withoutNotionId(name: string): string {
  if (NOTION_ID.test(name)) return name.replace(NOTION_ID, '')
  const at = name.lastIndexOf('.')
  const stem = at > 0 ? name.slice(0, at) : name
  const extension = at > 0 ? name.slice(at) : ''
  return `${stem.replace(NOTION_ID, '')}${extension}`
}
export function hasNotionId(name: string): boolean {
  const at = name.lastIndexOf('.')
  return NOTION_ID.test(at > 0 ? name.slice(0, at) : name)
}
export function safeParts(
  path: string,
  each: (part: string) => string = (part) => part,
  named: (part: string, extension?: string) => string = safeName,
): string {
  const parts = path.split('/').filter(Boolean).map(ordenName)
  const last = parts.pop() ?? ''
  const at = last.lastIndexOf('.')
  const stem = at > 0 ? last.slice(0, at) : last
  const extension = at > 0 ? last.slice(at) : ''
  const folders = parts.map((one) => named(each(one)))
  const name = `${named(each(stem), extension)}${extension}`
  return [...folders, name].join('/')
}
export function titleFrom(text: string): string | null {
  for (const line of text.split('\n')) {
    const said = line.trim()
    if (!said) continue
    return safeName(said.slice(headingMark(said).length))
  }
  return null
}
export function joined(folder: string, relative: string): string {
  const parts = folder ? folder.split('/') : []
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
export const nameKey = (path: string): string => path.normalize('NFC').toLowerCase()
export class Names {
  private readonly taken = new Set<string>()
  private readonly kept = new Set<string>()
  free(path: string, own = false): string {
    const free = freePath(path, (candidate) => {
      const key = nameKey(candidate)
      return this.taken.has(key) || (this.kept.has(key) && !(own && candidate === path))
    })
    this.taken.add(nameKey(free))
    return free
  }
  keep(path: string) {
    this.kept.add(nameKey(path))
  }
  hold(path: string) {
    this.taken.add(nameKey(path))
  }
  has(path: string): boolean {
    return this.taken.has(nameKey(path))
  }
}
export function pageLink(name: string, shown: string | null = null, embed = false): string {
  if (!wikilinkCannotName(name)) {
    return `${embed ? '!' : ''}[[${name}${shown === null ? '' : `|${shown}`}]]`
  }
  const words = (shown ?? name).replace(/[[\]\\]/g, (one) => `\\${one}`)
  return `[${words}](${encodeTarget(`${name}.md`)})`
}
