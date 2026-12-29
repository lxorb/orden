import {
  flag,
  listOf,
  maybe,
  only,
  orElse,
  orNull,
  orRead,
  type Reader,
  recordIn,
  refused,
  shaped,
  string,
  where,
} from './shape'
import {
  CARD_BRANDS,
  FIELD_KINDS,
  IDENTITY_FIELDS,
  ITEM_KINDS,
  MATCH_RULES,
  VAULT_COLORS,
  VAULT_ICONS,
  WIFI_SECURITY,
  type Content,
  type ContentOf,
  type Envelope,
  type ItemKind,
  type Roster,
  type VaultMeta,
} from './types'
import { keyProofIn } from './wire'

const number = only((value): value is number => typeof value === 'number' && Number.isFinite(value))
const id = where(string, (value) => value !== '')
const text = orElse(string, '')
const zero = orElse(number, 0)
const size: Reader<number> = (value) => Math.max(0, Math.trunc(zero(value)))
const list = <T>(read: Reader<T>) => orRead(listOf(read), [])
const word =
  <T extends string>(words: readonly T[], fallback: T, unknown = fallback): Reader<T> =>
  (value) =>
    value === undefined ? fallback : (words.find((one) => one === string(value)) ?? unknown)
const one: Reader<1> = (value) => (value === undefined || value === 1 ? 1 : refused())
const nameOrNull: Reader<string | null> = (value) => {
  const name = maybe(string)(value)
  return name === '' ? null : name
}
const mark: Reader<string | undefined> = (value) => nameOrNull(value) ?? undefined
const fields = list(shaped({ id, name: text, kind: word(FIELD_KINDS, 'text', 'hidden'), value: text }))
const sections = list(shaped({ id, name: text, fields }))
const passkey = shaped({
  id,
  rpId: text,
  rpName: text,
  userName: text,
  userDisplayName: text,
  userHandle: text,
  credentialId: text,
  privateKey: text,
  algorithm: orElse(number, -7),
  counter: zero,
  created: zero,
  note: text,
})
const IDENTITY_KEYS = Object.values(IDENTITY_FIELDS).flat()
const written = shaped(Object.fromEntries(IDENTITY_KEYS.map((key) => [key, orElse(string, undefined)])))
const common = { title: text, note: text, fields }
const CONTENTS: { [K in ItemKind]: Reader<Omit<ContentOf<K>, 'kind'>> } = {
  login: shaped({
    ...common,
    email: text,
    username: text,
    password: text,
    totp: text,
    websites: list(shaped({ url: text, match: word(MATCH_RULES, 'domain') })),
    passkeys: list(passkey),
  }),
  card: shaped({
    ...common,
    holder: text,
    brand: word(CARD_BRANDS, 'other'),
    number: text,
    expiry: text,
    code: text,
    pin: text,
  }),
  note: shaped(common),
  identity: shaped({ ...common, values: orRead(written, {}), sections }),
  custom: shaped({ ...common, template: text, mark, sections }),
  ssh: shaped({ ...common, privateKey: text, publicKey: text, sections }),
  wifi: shaped({ ...common, ssid: text, password: text, security: word(WIFI_SECURITY, 'wpa2'), sections }),
}
const alias = shaped({ ...common, address: text, name: text, mailboxes: list(string) })
const loginOfAlias: Reader<Content> = (value) => {
  const { title, note, fields, address, name, mailboxes } = alias(value)
  const said = [['Display name', name] as const, ...mailboxes.map((one) => ['Forwards to', one] as const)]
  const more = said.map(([name, value], at) => ({ id: `alias-${String(at)}`, name, kind: 'text' as const, value }))
  return { ...blank('login'), title, note, fields: [...fields, ...more.filter((one) => one.value)], email: address }
}
const content: Reader<Content> = (value) => {
  const said = string(recordIn(value)?.kind)
  if (said === 'alias') return loginOfAlias(value)
  const kind = word(ITEM_KINDS, 'custom')(said)
  return { kind, ...CONTENTS[kind](value) } as Content
}
const enveloped = shaped({
  v: one,
  content,
  folder: nameOrNull,
  trashed: maybe(number),
  pinned: orElse(flag, false),
  monitored: orElse(flag, true),
  attachments: list(shaped({ id, name: text, type: text, size, key: text })),
  created: zero,
  modified: orElse(number, undefined),
  used: maybe(number),
})
const envelope: Reader<Envelope> = (value) => {
  const { modified, used, ...read } = enveloped(value)
  return { ...read, modified: modified ?? read.created, used }
}
const people: Reader<Roster | undefined> = (value) => {
  if (value === undefined) return undefined
  const placed = Object.entries(recordIn(value) ?? refused()).map(
    ([email, one]) => [email, one, keyProofIn(one)] as const,
  )
  return Object.fromEntries(
    placed.filter(([, one, proof]) => proof !== null || one === null).map(([email, , proof]) => [email, proof]),
  )
}
const vaultMeta: Reader<VaultMeta> = shaped({
  v: one,
  name: text,
  description: text,
  color: word(VAULT_COLORS, 'purple'),
  icon: word(VAULT_ICONS, 'home'),
  mark,
  folders: list(shaped({ id, name: text, parent: nameOrNull, mark })),
  hidePasswordsFromViewers: orElse(flag, false),
  people,
})
export const contentIn = orNull(content)
export const envelopeIn = orNull(envelope)
export const vaultMetaIn = orNull(vaultMeta)
export function blank<K extends ItemKind>(kind: K): ContentOf<K> {
  return content({ kind }) as ContentOf<K>
}
export function newEnvelope(content: Content, now: number): Envelope {
  return {
    v: 1,
    content,
    folder: null,
    trashed: null,
    pinned: false,
    monitored: true,
    attachments: [],
    created: now,
    modified: now,
    used: null,
  }
}
