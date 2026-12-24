import { untilLoaded } from '@orden/contracts'
import Users from 'lucide/dist/esm/icons/users.mjs'
import { ACCENTS } from '../../theme/src/api'

export type IconNode = [tag: string, attrs: Record<string, string | number | undefined>][]
export const SHARED_MARK: IconNode = Users
let library: Record<string, IconNode> | null = null
export async function loadIcons(): Promise<Record<string, IconNode>> {
  if (library) return library
  const module = (await untilLoaded(() => import('lucide'))) as unknown as Record<string, unknown>
  const found: Record<string, IconNode> = {}
  for (const [name, value] of Object.entries(module)) {
    if (Array.isArray(value)) found[name] = value as IconNode
  }
  library = found
  return found
}
export function shapeFor(library: Record<string, IconNode>, chosen: string | null): IconNode | null {
  return chosen && Object.hasOwn(library, chosen) ? (library[chosen] ?? null) : null
}
export type WrittenIcon =
  | { kind: 'lucide'; name: string }
  | { kind: 'emoji'; text: string }
  | { kind: 'set'; set: string; name: string }
  | { kind: 'picture'; src: string }
  | { kind: 'mask'; src: string }
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\p{Regional_Indicator})+$/u
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u
const LONGEST = 16
const PREFIXED = /^([a-z][a-z\d-]*):(.+)$/
export const LONGEST_PICTURE = 2048
const KEPT_PICTURE = /^data:image\/png;base64,[A-Za-z\d+/]+={0,2}$/
export function isKeptPicture(value: string | null | undefined): boolean {
  return !!value && value.length <= LONGEST_PICTURE && KEPT_PICTURE.test(value)
}
export const MASKED = 'mask:'
export function isKeptMask(value: string | null | undefined): boolean {
  return (
    !!value && value.length <= LONGEST_PICTURE && value.startsWith(MASKED) && isKeptPicture(value.slice(MASKED.length))
  )
}
export function readIcon(value: string | null | undefined): WrittenIcon | null {
  const said = (value ?? '').trim()
  if (!said) return null
  if (isKeptPicture(said)) return { kind: 'picture', src: said }
  if (isKeptMask(said)) return { kind: 'mask', src: said.slice(MASKED.length) }
  if (said.length <= LONGEST && PICTURE.test(said) && EMOJI.test(said)) {
    return { kind: 'emoji', text: said }
  }
  const [, set, name] = PREFIXED.exec(said) ?? []
  if (set && name) {
    return set === LUCIDE ? { kind: 'lucide', name } : { kind: 'set', set, name }
  }
  return { kind: 'lucide', name: said }
}
export const LUCIDE = 'lucide'
export const EMOJI_SET = 'emoji'
export const BRANDS = 'simple-icons'
export const EMOJI_OUTLINE = 'fluent-emoji-high-contrast'
export const SITE_ICONS = 'site'
export function siteOfIcon(value: string | null | undefined): string | null {
  const icon = readIcon(value)
  return icon?.kind === 'set' && icon.set === SITE_ICONS ? icon.name : null
}
const TINTED_SETS: ReadonlySet<string> = new Set([EMOJI_OUTLINE])
export function takesTint(icon: WrittenIcon | null): boolean {
  if (!icon) return false
  return icon.kind === 'lucide' || icon.kind === 'mask' || (icon.kind === 'set' && TINTED_SETS.has(icon.set))
}
export function inOneColour(icon: WrittenIcon | null): boolean {
  return takesTint(icon) || (icon?.kind === 'set' && icon.set === BRANDS)
}
export function brandIcon(slug: string): string {
  return writtenIcon(BRANDS, slug)
}
const SITES: Readonly<Record<string, string>> = {
  'code.visualstudio.com': 'visualstudiocode',
  'chat.openai.com': 'openai',
  chatgpt: 'openai',
  obsproject: 'obsstudio',
  youtu: 'youtube',
  twitter: 'x',
  'gemini.google.com': 'googlegemini',
  'drive.google.com': 'googledrive',
  'docs.google.com': 'googledocs',
  'calendar.google.com': 'googlecalendar',
  'mail.google.com': 'gmail',
  'maps.google.com': 'googlemaps',
  'teams.microsoft.com': 'microsoftteams',
}
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or'])
export function siteBrand(address: string | null | undefined): string | null {
  if (!address) return null
  let host: string
  try {
    const url = new URL(address)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    host = url.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
  const own = SITES[host]
  if (own) return own
  const labels = host.split('.')
  if (labels.length < 2 || /^\d+$/.test(labels.at(-1) ?? '')) return null
  const at = labels.length >= 3 && SECOND_LEVEL.has(labels.at(-2) ?? '') ? -3 : -2
  const name = labels.at(at) ?? ''
  return SITES[name] ?? (/^[a-z\d]+$/.test(name) ? name : null)
}
export function writtenIcon(set: string, name: string): string {
  if (set === EMOJI_SET) return name
  return set === LUCIDE ? iconValue(name) : `${set}:${name}`
}
export function squash(name: string): string {
  return name.replace(/[^A-Za-z0-9]/g, '').toLowerCase()
}
let squashed: { of: Record<string, IconNode>; names: Map<string, string> } | null = null
function squashedNames(library: Record<string, IconNode>): Map<string, string> {
  if (squashed?.of === library) return squashed.names
  const names = new Map<string, string>()
  for (const key of Object.keys(library)) {
    if (!names.has(squash(key))) names.set(squash(key), key)
  }
  squashed = { of: library, names }
  return names
}
const PACKS = ['li', 'ri', 'fa', 'bx', 'ib', 'lu', 'si', 'oc', 'gi']
export function keyNamed(library: Record<string, IconNode>, name: string): string | null {
  const names = squashedNames(library)
  const asked = squash(name)
  const whole = names.get(asked)
  if (whole) return whole
  const pack = PACKS.find((one) => asked.startsWith(one) && asked.length > one.length)
  return pack ? (names.get(asked.slice(pack.length)) ?? null) : null
}
export function iconValue(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([A-Za-z])(\d)/g, '$1-$2')
    .toLowerCase()
}
export function sameIcon(one: string | null, other: string | null): boolean {
  if (one === other) return true
  const mine = readIcon(one)
  const yours = readIcon(other)
  if (!mine || mine.kind !== yours?.kind) return false
  if (mine.kind === 'lucide' && yours.kind === 'lucide') {
    return squash(mine.name) === squash(yours.name)
  }
  return JSON.stringify(mine) === JSON.stringify(yours)
}
export { ICON_COLOUR_KEY, ICON_KEY } from '@orden/scan/note'
export function isIconTint(value: string | null | undefined): boolean {
  const said = (value ?? '').trim().toLowerCase()
  return !!said && ACCENTS.some((accent) => accent.id === said)
}
export function readTint(value: string | null | undefined): string | null {
  const said = (value ?? '').trim().toLowerCase()
  return isIconTint(said) ? said : null
}
export function initial(name: string): string {
  const first = name.trim().codePointAt(0)
  return first === undefined ? '·' : String.fromCodePoint(first).toUpperCase()
}
