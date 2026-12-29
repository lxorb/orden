import { brandOf, expiryOf } from '../card'
import { blank } from '../envelope'
import { nameOf } from '../fields'
import { jsonIn, oneOf, recordIn, type Fields } from '../shape'
import { totpIn, totpUri } from '../totp'
import {
  FIELD_KINDS,
  type Card,
  type Content,
  type ContentOf,
  type Custom,
  type Field,
  type Identity,
  type IdentityKey,
  type ItemKind,
  type Login,
  type MatchRule,
  type Note,
  type Passkey,
  type Section,
  type SshKey,
  type Website,
  type Wifi,
  type WifiSecurity,
} from '../types'
import { hostOf, normalizeUrl } from '../urls'
import { csvHeader, csvRecords, type CsvRecord } from './csv'
import { COLUMNS, type CsvSource, hasColumns } from './sources'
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
export const recordsOf = (value: unknown): Fields[] => listOf(value).map(recordOf)
export const textsOf = (value: unknown): string[] => listOf(value).map(stringOf)
export const joined = (parts: readonly unknown[], by: string): string =>
  parts
    .map((one) => stringOf(one).trim())
    .filter((one) => one !== '')
    .join(by)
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
export function totpOf(text: string): string {
  const trimmed = text.trim()
  const parsed = totpIn(trimmed)
  return parsed === null ? trimmed : totpUri(parsed)
}
export function fieldOf(name: unknown, given: unknown, said: unknown): Field {
  const value = stringOf(given)
  const kind = oneOf(FIELD_KINDS, said, 'hidden')
  return { id: newId(), name: stringOf(name), kind, value: kind === 'totp' ? totpOf(value) : value }
}
export interface Extra {
  name: unknown
  value: unknown
  kind: unknown
}
export function fieldsOf(entries: readonly Extra[]): Field[] {
  return entries.map((one) => fieldOf(one.name, one.value, one.kind)).filter((one) => one.value !== '')
}
export function sectionOf(name: unknown, fields: Field[]): Section {
  return { id: newId(), name: stringOf(name), fields }
}
export function urlsIn(text: string): string[] {
  return text
    .split(/[\r\n]+|,\s*(?=[a-z][a-z0-9+.-]*:\/\/)/i)
    .map((one) => one.trim())
    .filter((one) => one !== '')
}
type Url = string | { url: unknown; match: MatchRule | undefined }
const ONLY_SCHEME = /^[a-z][a-z0-9+.-]*:\/*$/i
function websitesOf(urls: readonly Url[]): Website[] {
  const websites = new Map<string, Website>()
  for (const one of urls) {
    const { url: given, match = 'domain' } = typeof one === 'string' ? { url: one } : one
    const raw = stringOf(given)
    const url = normalizeUrl(raw) ?? raw.trim().replace(ONLY_SCHEME, '')
    if (url !== '' && !websites.has(url)) websites.set(url, { url, match })
  }
  return [...websites.values()]
}
export function skippedOnly(name: string, reason: string): Imported {
  return { vaults: [], skipped: [{ reason, title: name }] }
}
type Parts<C extends Content, Read extends keyof C = never> = {
  [K in Exclude<keyof C, 'kind' | Read>]?: C[K] extends string ? unknown : C[K]
}
function made<K extends ItemKind>(kind: K, parts: Fields): ContentOf<K> {
  const read = ([key, empty]: [string, unknown]) => {
    const given = parts[key] ?? empty
    if (key === 'sections') return [key, (given as Section[]).filter((one) => one.fields.length > 0)]
    if (typeof empty !== 'string') return [key, given]
    return [key, key === 'title' ? stringOf(given).trim() : stringOf(given)]
  }
  return Object.fromEntries(Object.entries(blank(kind)).map(read)) as ContentOf<K>
}
export interface LoginParts extends Parts<Login, 'websites'> {
  urls?: readonly Url[]
}
export function loginOf({ urls = [], ...parts }: LoginParts): Login {
  const websites = websitesOf(urls)
  const login = made('login', { ...parts, websites })
  const email = login.email.trim()
  const username = login.username.trim()
  const toEmail = email === '' && username.includes('@')
  return {
    ...login,
    title: login.title || (hostOf(websites[0]?.url ?? '') ?? '').replace(/^www\./, ''),
    email: toEmail ? username : email,
    username: toEmail ? '' : username,
    totp: totpOf(login.totp),
  }
}
export function noteOf(title: unknown, note: unknown, fields: Field[] = []): Note {
  return made('note', { title, note, fields })
}
export function loginOrNoteOf(parts: LoginParts): Content {
  const login = loginOf(parts)
  const isLogin = login.websites.length > 0 || login.email || login.username || login.password || login.totp
  return isLogin ? login : noteOf(parts.title, parts.note, parts.fields)
}
export function cardOf(parts: Parts<Card, 'brand'>): Card {
  const card = made('card', parts)
  const number = card.number.replace(/[\s-]/g, '')
  return {
    ...card,
    holder: card.holder.trim(),
    brand: brandOf(number),
    number,
    expiry: expiryOf(card.expiry) || card.expiry.trim(),
    code: card.code.trim(),
    pin: card.pin.trim(),
  }
}
export type IdentityValues = Partial<Record<IdentityKey, unknown>>
export function valuesOf(raw: Readonly<Fields>, keys: Readonly<Record<string, IdentityKey>>): IdentityValues {
  return Object.fromEntries(Object.entries(keys).map(([from, to]) => [to, raw[from]]))
}
function writtenOf(values: IdentityValues): Identity['values'] {
  return Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, stringOf(value).trim()] as const)
      .filter(([, value]) => value !== ''),
  )
}
interface IdentityEntry extends Extra {
  places?: IdentityValues
}
export interface IdentityParts extends Parts<Identity, 'values'> {
  values?: IdentityValues
  extra?: readonly IdentityEntry[]
}
export function identityOf({ extra = [], values: given = {}, sections = [], ...parts }: IdentityParts): Identity {
  const values = writtenOf(given)
  const unplaced = extra.filter(({ places = {} }) => {
    const written = writtenOf(places)
    const keys = Object.keys(written)
    const fits = keys.length > 0 && !keys.some((key) => key in values)
    if (fits) Object.assign(values, written)
    return !fits
  })
  const fullName = nameOf(values)
  const identity = made('identity', { ...parts, sections: [sectionOf('Imported', fieldsOf(unplaced)), ...sections] })
  return {
    ...identity,
    title: identity.title || fullName,
    values: fullName === '' ? values : { ...values, fullName },
  }
}
export const customOf = (parts: Parts<Custom>): Custom => made('custom', parts)
export function sshOf(parts: Parts<SshKey>): SshKey {
  const ssh = made('ssh', parts)
  return { ...ssh, publicKey: ssh.publicKey.trim() }
}
const WIFI_ORDER: readonly WifiSecurity[] = ['wpa3', 'wpa2', 'wpa', 'wep']
function wifiSecurityOf(text: string): WifiSecurity {
  const word = text.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (word === '' || word === 'open' || word === 'nopassword') return 'none'
  return WIFI_ORDER.find((one) => word.includes(one)) ?? 'wpa2'
}
export function wifiOf({ security, ...parts }: Parts<Wifi, 'security'> & { security: unknown }): Wifi {
  const wifi = made('wifi', parts)
  return {
    ...wifi,
    ssid: wifi.ssid.trim(),
    security: wifiSecurityOf(stringOf(security) || (wifi.password ? 'wpa2' : '')),
  }
}
const PASSKEY_TEXTS = ['rpId', 'rpName', 'userName', 'userDisplayName', 'userHandle', 'credentialId', 'note'] as const
export function passkeyOf(key: Fields, privateKey: unknown, created: unknown): Passkey {
  const texts = Object.fromEntries(PASSKEY_TEXTS.map((name) => [name, stringOf(key[name])]))
  const numbers = { algorithm: -7, counter: Number(stringOf(key.counter)) || 0, created: dateOf(created) ?? 0 }
  return {
    ...(texts as Record<(typeof PASSKEY_TEXTS)[number], string>),
    ...numbers,
    id: newId(),
    privateKey: stringOf(privateKey),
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
export function folderPaths(folders: unknown, id: string, name: string, parent: string): Map<string, string> {
  const byId = new Map(recordsOf(folders).map((one) => [stringOf(one[id]), one]))
  const namesOf = (at: string, seen: readonly string[]): string[] => {
    const folder = seen.includes(at) ? undefined : byId.get(at)
    return folder ? [...namesOf(stringOf(folder[parent]), [...seen, at]), stringOf(folder[name])] : []
  }
  return new Map([...byId.keys()].map((one) => [one, joined(namesOf(one, []), '/')]))
}
const CHOICES = ['kind', 'brand', 'security', 'template']
function isEmptyContent(content: Content): boolean {
  const written: [string, unknown][] = Object.entries(content).filter(([key]) => !CHOICES.includes(key))
  return written.every(([, value]) => Object.keys(value ?? {}).length === 0)
}
export interface Found {
  content: Content
  vault?: unknown
  created?: unknown
  modified?: unknown
  pinned?: boolean
  trashed?: boolean
  folder?: unknown
}
export class Collector {
  private readonly vaults = new Map<string, ImportedItem[]>()
  private readonly skipped: Skipped[] = []
  constructor(private readonly fallback: string) {}
  each<T>(items: readonly T[], titleOf: (item: T) => unknown, read: (item: T) => Found | undefined): void {
    for (const item of items) {
      try {
        const found = read(item)
        if (found && !isEmptyContent(found.content)) this.add(found)
      } catch {
        this.skip('The item could not be read.', titleOf(item))
      }
    }
  }
  private add({ content, vault, created, modified, pinned = false, trashed = false, folder }: Found): void {
    const key = stringOf(vault).trim() || this.fallback
    const items = this.vaults.get(key) ?? []
    const times = { created: dateOf(created), modified: dateOf(modified) }
    items.push({ content, ...times, pinned, trashed, folder: stringOf(folder).trim() || null })
    this.vaults.set(key, items)
  }
  keptAsNote(kind: string, title: unknown): void {
    this.skip(`Kept as a note: Orden has no kind for "${kind}".`, title)
  }
  skip(reason: string, title: unknown): void {
    this.skipped.push({ reason, title: stringOf(title) })
  }
  result(): Imported {
    return { vaults: Array.from(this.vaults, ([name, items]) => ({ name, items })), skipped: this.skipped }
  }
}
export interface Row {
  cell: (...names: string[]) => string
  has: (name: string) => boolean
  others: (known: ReadonlySet<string>) => [string, string][]
}
function rowOf(record: CsvRecord): Row {
  const cells = Object.entries(record)
  return {
    cell: (...names) => pick(record, ...names),
    has: (name) => cells.some(([key]) => key.toLowerCase() === name),
    others: (known) => cells.filter(([key, value]) => !known.has(key.toLowerCase()) && value !== ''),
  }
}
export const notCsvOf = (app: string) => new ImportError(`This is not a ${app} CSV export.`)
export function fromCsv(
  source: CsvSource,
  text: string,
  app: string,
  read: (row: Row, into: Collector) => Found | undefined,
): Imported {
  if (!hasColumns(csvHeader(text), COLUMNS[source].needs)) throw notCsvOf(app)
  const into = new Collector(app)
  const rows = csvRecords(text).map(rowOf)
  into.each(
    rows,
    ({ cell }) => cell('title', 'name'),
    (row) => read(row, into),
  )
  return into.result()
}
