import { blank } from '../envelope'
import { jsonIn, type Fields } from '../shape'
import type { Content, Field, IdentityKey, MatchRule, Section } from '../types'
import {
  Collector,
  ImportError,
  cardOf,
  customOf,
  dateOf,
  dayOf,
  fieldOf,
  folderPaths,
  identityOf,
  itemOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  passkeyOf,
  recordOf,
  sectionOf,
  skippedOnly,
  sshOf,
  stringOf,
  textOf,
  valuesOf,
  wifiOf,
  type Files,
  type LoginParts,
} from './build'
import { csvRecords, type CsvRecord } from './csv'
import type { Imported } from './types'

const NAME = 'Proton Pass'
const ENCRYPTED = 'The export is encrypted with a passphrase: export it again from Proton Pass without one.'
const MODES: Record<number, MatchRule> = {
  0: 'domain',
  1: 'exact',
  2: 'never',
  3: 'prefix',
  6: 'exact',
}
const WIFI: Record<number, string> = { 0: 'none', 1: 'wpa', 2: 'wpa2', 3: 'wpa3', 4: 'wep' }
const IDENTITY: Record<string, IdentityKey> = {
  fullName: 'fullName',
  email: 'email',
  phoneNumber: 'phone',
  firstName: 'firstName',
  middleName: 'middleName',
  lastName: 'lastName',
  birthdate: 'birthdate',
  gender: 'gender',
  organization: 'organization',
  streetAddress: 'street',
  floor: 'floor',
  zipOrPostalCode: 'zip',
  city: 'city',
  stateOrProvince: 'state',
  countryOrRegion: 'country',
  county: 'county',
  socialSecurityNumber: 'ssn',
  passportNumber: 'passport',
  licenseNumber: 'license',
  website: 'website',
  xHandle: 'x',
  secondPhoneNumber: 'secondPhone',
  linkedin: 'linkedin',
  reddit: 'reddit',
  facebook: 'facebook',
  yahoo: 'yahoo',
  instagram: 'instagram',
  company: 'company',
  jobTitle: 'jobTitle',
  personalWebsite: 'personalWebsite',
  workPhoneNumber: 'workPhone',
  workEmail: 'workEmail',
}
const KNOWN = ['login', 'note', 'alias', 'creditCard', 'identity', 'sshKey', 'wifi', 'custom']
const IDENTITY_EXTRA = ['extraPersonalDetails', 'extraAddressDetails', 'extraContactDetails', 'extraWorkDetails']
export function parseProton(data: string | Files): Imported {
  if (typeof data !== 'string') return parseProtonZip(data)
  const head = data.trimStart()
  if (head.startsWith('-----BEGIN PGP')) return skippedOnly(NAME, ENCRYPTED)
  return head.startsWith('{') ? parseProtonJson(data) : parseProtonCsv(data)
}
function parseProtonZip(files: Files): Imported {
  const names = Object.keys(files)
  if (names.some((name) => name.endsWith('data.pgp'))) return skippedOnly(NAME, ENCRYPTED)
  const bytes = files[names.find((name) => name.endsWith('data.json')) ?? '']
  if (bytes === undefined) throw new ImportError('The archive has no Proton Pass data.json.')
  return parseProtonJson(textOf(bytes))
}
function timestampText(value: unknown): string {
  const { seconds } = recordOf(value)
  if (seconds !== undefined) return dayOf(Number(stringOf(seconds)))
  const raw = stringOf(value)
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : dayOf(raw)
}
function extraFieldOf(field: Fields): Field {
  const name = stringOf(field.fieldName)
  const data = recordOf(field.data)
  switch (field.type) {
    case 'hidden':
      return fieldOf(name, stringOf(data.content), 'hidden')
    case 'totp':
      return fieldOf(name, stringOf(data.totpUri), 'totp')
    case 'timestamp':
      return fieldOf(name, timestampText(data.timestamp), 'date')
    default:
      return fieldOf(name, stringOf(data.content))
  }
}
function extraFieldsOf(raw: unknown): Field[] {
  return listOf(raw)
    .map(recordOf)
    .map(extraFieldOf)
    .filter((field) => field.name !== '' || field.value !== '')
}
function sectionsOf(raw: unknown): Section[] {
  return listOf(raw)
    .map(recordOf)
    .map((section) => sectionOf(stringOf(section.sectionName), extraFieldsOf(section.sectionFields)))
}
function urlsOf(autofill: unknown, urls: readonly string[]): NonNullable<LoginParts['urls']> {
  const modes = listOf(autofill).map(recordOf)
  if (modes.length === 0) return urls
  return modes.map((one) => ({ url: stringOf(one.url), match: MODES[Number(one.mode ?? 0)] }))
}
function contentOf(item: Fields): Content {
  const data = recordOf(item.data)
  const meta = recordOf(data.metadata)
  const content = recordOf(data.content)
  const shared = {
    title: stringOf(meta.name).trim(),
    note: stringOf(meta.note),
    fields: extraFieldsOf(data.extraFields),
  }
  switch (data.type) {
    case 'login': {
      const legacy = typeof content.username === 'string' && content.itemEmail === undefined
      const passkeys = listOf(content.passkeys).map(recordOf)
      return loginOf({
        ...shared,
        email: stringOf(legacy ? content.username : content.itemEmail),
        username: legacy ? '' : stringOf(content.itemUsername),
        password: stringOf(content.password),
        totp: stringOf(content.totpUri),
        urls: urlsOf(content.autofillUrls, listOf(content.urls).map(stringOf)),
        passkeys: passkeys.map((key) =>
          passkeyOf({ ...key, rpId: stringOf(key.rpId) || key.domain }, stringOf(key.content), key.createTime),
        ),
      })
    }
    case 'alias':
      return { ...blank('alias'), ...shared, address: stringOf(item.aliasEmail) }
    case 'creditCard':
      return cardOf({
        ...shared,
        holder: stringOf(content.cardholderName),
        number: stringOf(content.number),
        expiry: stringOf(content.expirationDate),
        code: stringOf(content.verificationNumber),
        pin: stringOf(content.pin),
      })
    case 'identity':
      return identityOf({
        ...shared,
        values: valuesOf(content, IDENTITY),
        extra: IDENTITY_EXTRA.flatMap((key) => extraFieldsOf(content[key])),
        sections: sectionsOf(content.extraSections),
      })
    case 'sshKey':
      return sshOf({
        ...shared,
        privateKey: stringOf(content.privateKey),
        publicKey: stringOf(content.publicKey),
        sections: sectionsOf(content.sections),
      })
    case 'wifi':
      return wifiOf({
        ...shared,
        ssid: stringOf(content.ssid),
        password: stringOf(content.password),
        security: WIFI[Number(content.security ?? 0)] ?? '',
        sections: sectionsOf(content.sections),
      })
    case 'custom':
      return customOf({ ...shared, sections: sectionsOf(content.sections) })
    default:
      return noteOf(shared.title, shared.note, shared.fields)
  }
}
function parseProtonJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (root.encrypted === true) return skippedOnly(NAME, ENCRYPTED)
  if (root.vaults === undefined) throw new ImportError('This is not a Proton Pass export.')
  const into = new Collector(NAME)
  for (const vault of Object.values(recordOf(root.vaults)).map(recordOf)) {
    const folders = listOf(vault.folders).map(recordOf)
    const paths = folderPaths(
      folders.map((folder) => ({
        id: stringOf(folder.folderId),
        name: stringOf(folder.name),
        parent: stringOf(folder.parentFolderId),
      })),
    )
    for (const item of listOf(vault.items).map(recordOf)) {
      const content = contentOf(item)
      const kind = stringOf(recordOf(item.data).type)
      if (!KNOWN.includes(kind)) into.keptAsNote(kind, content.title)
      if (listOf(item.files).length > 0) into.skip('Its attachments were not imported.', content.title)
      into.add(
        itemOf(content, {
          created: dateOf(item.createTime),
          modified: dateOf(item.modifyTime),
          pinned: item.pinned === true,
          trashed: Number(item.state) === 2,
          folder: paths.get(stringOf(item.folderId)) ?? null,
        }),
        stringOf(vault.name),
      )
    }
  }
  return into.result()
}
function csvContentOf(row: CsvRecord, hasEmail: boolean): Content | null {
  const { name: title = '', note = '', email = '', username = '' } = row
  switch (row.type ?? '') {
    case '':
    case 'login':
      return loginOf({
        title,
        note,
        email: hasEmail ? email : username,
        username: hasEmail ? username : '',
        password: row.password ?? '',
        totp: row.totp ?? '',
        urls: urlsOf(jsonIn(row.autofillUrls ?? ''), (row.url ?? '').split(/,\s*|\r?\n/)),
      })
    case 'creditCard': {
      const card = recordOf(jsonIn(note))
      return cardOf({
        title,
        note: stringOf(card.note),
        holder: stringOf(card.cardholderName),
        number: stringOf(card.number),
        expiry: stringOf(card.expirationDate),
        code: stringOf(card.verificationNumber),
        pin: stringOf(card.pin),
      })
    }
    case 'identity': {
      const raw = recordOf(jsonIn(note))
      return identityOf({ title, note: stringOf(raw.note), values: valuesOf(raw, IDENTITY) })
    }
    case 'alias': {
      const address = email || username
      return address === '' ? null : { ...blank('alias'), title, note, address }
    }
    default:
      return noteOf(title, note)
  }
}
function parseProtonCsv(text: string): Imported {
  const rows = csvRecords(text)
  const first = rows[0]
  if (first && !('name' in first && 'password' in first)) {
    throw new ImportError('This is not a Proton Pass CSV export.')
  }
  const hasEmail = first !== undefined && 'email' in first
  const into = new Collector(NAME)
  for (const row of rows) {
    const content = csvContentOf(row, hasEmail)
    const type = row.type ?? ''
    if (content === null) continue
    if (!['', 'login', 'note', 'creditCard', 'identity', 'alias'].includes(type)) {
      into.skip(`Kept as a note: a Proton Pass CSV holds only the note of a "${type}".`, content.title)
    }
    into.add(itemOf(content, { created: dateOf(row.createTime), modified: dateOf(row.modifyTime) }), row.vault)
  }
  return into.result()
}
