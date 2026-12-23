import { brandOf, expiryOf } from '../card'
import { blank } from '../envelope'
import { jsonIn, recordIn, type Fields } from '../shape'
import { totpIn, totpUri } from '../totp'
import type {
  Card,
  Content,
  Custom,
  Field,
  FieldKind,
  Identity,
  IdentityKey,
  Login,
  MatchRule,
  Note,
  Passkey,
  Section,
  SshKey,
  Website,
  Wifi,
  WifiSecurity,
} from '../types'
import { hostOf, normalizeUrl } from '../urls'
import type { Imported, ImportedItem, Skipped } from './types'

export type Files = Record<string, Uint8Array>
export class ImportError extends Error {
  override name = 'ImportError'
}
export function textOf(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes)
}
export function stringOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'boolean' || Number.isFinite(value)) return String(value)
  return ''
}
export function recordOf(value: unknown): Fields {
  return recordIn(value) ?? {}
}
export function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
export function jsonOf(text: string): unknown {
  const value = jsonIn(text)
  if (value === null) throw new ImportError('The file is not JSON.')
  return value
}
export function pick(record: Readonly<Record<string, string>>, ...names: string[]): string {
  for (const name of names) {
    const found = record[name]
    if (found !== undefined && found !== '') return found
  }
  const lower = new Map(Object.entries(record).map(([key, value]) => [key.toLowerCase(), value]))
  for (const name of names) {
    const found = lower.get(name.toLowerCase())
    if (found !== undefined && found !== '') return found
  }
  return ''
}
function newId(): string {
  return globalThis.crypto.randomUUID()
}
export function fieldKindOf(kind: string): FieldKind {
  const word = kind.toLowerCase()
  if (['hidden', 'concealed', 'password', 'secret', 'pin', 'protected', 'masked'].includes(word)) {
    return 'hidden'
  }
  if (['totp', 'otp', 'onetimepassword', 'one-time password', '2fa'].includes(word)) return 'totp'
  if (['date', 'timestamp', 'monthyear', 'birthdate'].includes(word)) return 'date'
  return 'text'
}
export function totpOf(text: string): string {
  const trimmed = text.trim()
  const parsed = totpIn(trimmed)
  return parsed === null ? trimmed : totpUri(parsed)
}
export function fieldOf(name: string, value: string, kind: FieldKind = 'text'): Field {
  return { id: newId(), name, kind, value: kind === 'totp' ? totpOf(value) : value }
}
export interface Extra {
  name: string
  value: string
  kind?: FieldKind
}
export function fieldsOf(entries: readonly Extra[]): Field[] {
  return entries.filter((one) => one.value !== '').map((one) => fieldOf(one.name, one.value, one.kind))
}
export function sectionOf(name: string, fields: Field[]): Section {
  return { id: newId(), name, fields }
}
export function urlsIn(text: string): string[] {
  return text
    .split(/[\r\n]+|,\s*(?=[a-z][a-z0-9+.-]*:\/\/)/i)
    .map((one) => one.trim())
    .filter((one) => one !== '')
}
type Url = string | { url: string; match: MatchRule | undefined }
const ONLY_SCHEME = /^[a-z][a-z0-9+.-]*:\/*$/i
function websitesOf(urls: readonly Url[]): Website[] {
  const websites = new Map<string, Website>()
  for (const one of urls) {
    const { url: raw, match = 'domain' } = typeof one === 'string' ? { url: one } : one
    const url = normalizeUrl(raw) ?? raw.trim().replace(ONLY_SCHEME, '')
    if (url !== '' && !websites.has(url)) websites.set(url, { url, match })
  }
  return [...websites.values()]
}
export function skippedOnly(name: string, reason: string): Imported {
  return { vaults: [], skipped: [{ reason, title: name }] }
}
type Parts<C extends Content, Read extends keyof C = never> = Partial<Omit<C, 'kind' | Read>>
export interface LoginParts extends Parts<Login, 'websites'> {
  urls?: readonly Url[]
}
export function loginOf({ urls = [], ...parts }: LoginParts): Login {
  const websites = websitesOf(urls)
  const login = { ...blank('login'), ...parts, websites }
  const email = login.email.trim()
  const username = login.username.trim()
  const toEmail = email === '' && username.includes('@')
  return {
    ...login,
    title: login.title.trim() || (hostOf(websites[0]?.url ?? '') ?? '').replace(/^www\./, ''),
    email: toEmail ? username : email,
    username: toEmail ? '' : username,
    totp: totpOf(login.totp),
  }
}
export function noteOf(title: string, note: string, fields: Field[] = []): Note {
  return { ...blank('note'), title: title.trim(), note, fields }
}
export function cardOf(parts: Parts<Card, 'brand'>): Card {
  const card = { ...blank('card'), ...parts }
  const number = card.number.replace(/[\s-]/g, '')
  return {
    ...card,
    title: card.title.trim(),
    holder: card.holder.trim(),
    brand: brandOf(number),
    number,
    expiry: expiryOf(card.expiry) || card.expiry.trim(),
    code: card.code.trim(),
    pin: card.pin.trim(),
  }
}
function filled(sections: readonly Section[]): Section[] {
  return sections.filter((section) => section.fields.length > 0)
}
export type IdentityValues = Partial<Record<IdentityKey, string>>
export function valuesOf(raw: Readonly<Fields>, keys: Readonly<Record<string, IdentityKey>>): IdentityValues {
  return Object.fromEntries(Object.entries(keys).map(([from, to]) => [to, stringOf(raw[from])]))
}
function writtenOf(values: IdentityValues): IdentityValues {
  return Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([, value]) => value !== ''),
  )
}
export interface IdentityEntry extends Extra {
  places?: IdentityValues
}
export interface IdentityParts extends Parts<Identity> {
  extra?: readonly IdentityEntry[]
}
export function identityOf({ extra = [], ...parts }: IdentityParts): Identity {
  const identity = { ...blank('identity'), ...parts }
  const values = writtenOf(identity.values)
  const unplaced = extra.filter(({ places = {} }) => {
    const written = writtenOf(places)
    const keys = Object.keys(written)
    const fits = keys.length > 0 && !keys.some((key) => key in values)
    if (fits) Object.assign(values, written)
    return !fits
  })
  const { firstName, middleName, lastName } = values
  const fullName = values.fullName ?? [firstName, middleName, lastName].filter((one) => one !== undefined).join(' ')
  return {
    ...identity,
    title: identity.title.trim() || fullName,
    values: fullName === '' ? values : { ...values, fullName },
    sections: filled([sectionOf('Imported', fieldsOf(unplaced)), ...identity.sections]),
  }
}
export function customOf(parts: Parts<Custom>): Custom {
  const custom = { ...blank('custom'), ...parts }
  return { ...custom, title: custom.title.trim(), sections: filled(custom.sections) }
}
export function sshOf(parts: Parts<SshKey>): SshKey {
  const ssh = { ...blank('ssh'), ...parts }
  return { ...ssh, title: ssh.title.trim(), publicKey: ssh.publicKey.trim(), sections: filled(ssh.sections) }
}
const WIFI_ORDER: readonly WifiSecurity[] = ['wpa3', 'wpa2', 'wpa', 'wep']
function wifiSecurityOf(text: string): WifiSecurity {
  const word = text.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (word === '' || word === 'open' || word === 'nopassword') return 'none'
  return WIFI_ORDER.find((one) => word.includes(one)) ?? 'wpa2'
}
export function wifiOf({ security, ...parts }: Parts<Wifi, 'security'> & { security: string }): Wifi {
  const wifi = { ...blank('wifi'), ...parts, security: wifiSecurityOf(security || (parts.password ? 'wpa2' : '')) }
  return { ...wifi, title: wifi.title.trim(), ssid: wifi.ssid.trim(), sections: filled(wifi.sections) }
}
export function passkeyOf(key: Fields, privateKey: string, created: unknown): Passkey {
  return {
    id: newId(),
    rpId: stringOf(key.rpId),
    rpName: stringOf(key.rpName),
    userName: stringOf(key.userName),
    userDisplayName: stringOf(key.userDisplayName),
    userHandle: stringOf(key.userHandle),
    credentialId: stringOf(key.credentialId),
    privateKey,
    algorithm: -7,
    counter: Number(stringOf(key.counter)) || 0,
    created: dateOf(created) ?? 0,
    note: stringOf(key.note),
  }
}
export function dateOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
    return Math.abs(value) < 1e11 ? Math.round(value * 1000) : Math.round(value)
  }
  if (typeof value !== 'string' || value.trim() === '') return null
  const text = value.trim()
  if (/^-?\d+(\.\d+)?$/.test(text)) return dateOf(Number(text))
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : parsed
}
export function dayOf(value: unknown): string {
  const date = new Date(dateOf(value) ?? NaN)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}
export function folderPaths(
  folders: readonly { id: string; name: string; parent: string | null }[],
): Map<string, string> {
  const byId = new Map(folders.map((one) => [one.id, one]))
  const namesOf = (id: string | null, seen: readonly string[]): string[] => {
    const folder = id === null || seen.includes(id) ? undefined : byId.get(id)
    return folder ? [...namesOf(folder.parent, [...seen, folder.id]), folder.name.trim()] : []
  }
  return new Map(
    folders.map((one) => [
      one.id,
      namesOf(one.id, [])
        .filter((name) => name !== '')
        .join('/'),
    ]),
  )
}
export function itemOf(content: Content, parts: Partial<Omit<ImportedItem, 'content'>> = {}): ImportedItem {
  const { created = null, modified = null, pinned = false, trashed = false, folder } = parts
  return { content, created, modified, pinned, trashed, folder: (folder ?? '').trim() || null }
}
const CHOICES = ['kind', 'brand', 'provider', 'enabled', 'security', 'template']
function isEmptyContent(content: Content): boolean {
  const written: [string, unknown][] = Object.entries(content).filter(([key]) => !CHOICES.includes(key))
  return written.every(([, value]) => Object.keys(value ?? {}).length === 0)
}
export class Collector {
  private readonly vaults = new Map<string, ImportedItem[]>()
  private readonly skipped: Skipped[] = []
  constructor(private readonly fallback: string) {}
  private vault(name: string): ImportedItem[] {
    const key = name.trim() || this.fallback
    const items = this.vaults.get(key) ?? []
    this.vaults.set(key, items)
    return items
  }
  add(item: ImportedItem, vault = ''): void {
    if (!isEmptyContent(item.content)) this.vault(vault).push(item)
  }
  keptAsNote(kind: string, title: string): void {
    this.skip(`Kept as a note: Orden has no kind for "${kind}".`, title)
  }
  skip(reason: string, title: string): void {
    this.skipped.push({ reason, title })
  }
  result(): Imported {
    return { vaults: Array.from(this.vaults, ([name, items]) => ({ name, items })), skipped: this.skipped }
  }
}
