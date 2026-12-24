import { jsonIn, recordIn, type Fields } from '../shape'
import type { Content, Field, IdentityKey, MatchRule, Section } from '../types'
import {
  Collector,
  ImportError,
  aliasOf,
  cardOf,
  customOf,
  dayOf,
  fieldOf,
  folderPaths,
  fromCsv,
  identityOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  passkeyOf,
  recordOf,
  recordsOf,
  sectionOf,
  skippedOnly,
  sshOf,
  stringOf,
  textOf,
  textsOf,
  valuesOf,
  wifiOf,
  type Files,
  type LoginParts,
} from './build'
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
function extraFieldOf({ type, fieldName, data }: Fields): Field {
  const { content, totpUri, timestamp } = recordOf(data)
  if (type === 'totp') return fieldOf(fieldName, totpUri, 'totp')
  if (type === 'timestamp') return fieldOf(fieldName, timestampText(timestamp), 'date')
  return fieldOf(fieldName, content, type === 'hidden' ? 'hidden' : 'text')
}
const extraFieldsOf = (raw: unknown): Field[] =>
  recordsOf(raw)
    .map(extraFieldOf)
    .filter((field) => field.name !== '' || field.value !== '')
const sectionsOf = (raw: unknown): Section[] =>
  recordsOf(raw).map((section) => sectionOf(section.sectionName, extraFieldsOf(section.sectionFields)))
function urlsOf(autofill: unknown, urls: readonly string[]): NonNullable<LoginParts['urls']> {
  const modes = recordsOf(autofill)
  return modes.length === 0 ? urls : modes.map((one) => ({ url: one.url, match: MODES[Number(one.mode ?? 0)] }))
}
interface Shared {
  title: unknown
  note: unknown
  fields?: Field[]
}
function cardFrom(shared: Shared, raw: Fields): Content {
  const { cardholderName: holder, number, expirationDate: expiry, verificationNumber: code, pin } = raw
  return cardOf({ ...shared, holder, number, expiry, code, pin })
}
function identityFrom(shared: Shared, raw: Fields): Content {
  const extra = IDENTITY_EXTRA.flatMap((key) => extraFieldsOf(raw[key]))
  return identityOf({ ...shared, values: valuesOf(raw, IDENTITY), extra, sections: sectionsOf(raw.extraSections) })
}
function contentOf(item: Fields, into: Collector): Content {
  const { type, metadata, content: raw, extraFields } = recordOf(item.data)
  const { name: title, note } = recordOf(metadata)
  const content = recordOf(raw)
  const shared = { title, note, fields: extraFieldsOf(extraFields) }
  const sections = sectionsOf(content.sections)
  const { password, privateKey, publicKey, ssid, security } = content
  switch (type) {
    case 'login': {
      const legacy = typeof content.username === 'string' && content.itemEmail === undefined
      return loginOf({
        ...shared,
        email: legacy ? content.username : content.itemEmail,
        username: legacy ? '' : content.itemUsername,
        password,
        totp: content.totpUri,
        urls: urlsOf(content.autofillUrls, textsOf(content.urls)),
        passkeys: recordsOf(content.passkeys).map((key) =>
          passkeyOf({ ...key, rpId: stringOf(key.rpId) || key.domain }, key.content, key.createTime),
        ),
      })
    }
    case 'alias':
      return aliasOf({ ...shared, address: item.aliasEmail })
    case 'creditCard':
      return cardFrom(shared, content)
    case 'identity':
      return identityFrom(shared, content)
    case 'sshKey':
      return sshOf({ ...shared, privateKey, publicKey, sections })
    case 'wifi':
      return wifiOf({ ...shared, ssid, password, security: WIFI[Number(security ?? 0)], sections })
    case 'custom':
      return customOf({ ...shared, sections })
    default:
      if (type !== 'note') into.keptAsNote(stringOf(type), stringOf(title).trim())
      return noteOf(title, note, shared.fields)
  }
}
function parseProtonJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (root.encrypted === true) return skippedOnly(NAME, ENCRYPTED)
  if (root.vaults === undefined) throw new ImportError('This is not a Proton Pass export.')
  const into = new Collector(NAME)
  for (const vault of Object.values(recordOf(root.vaults)).map(recordOf)) {
    const paths = folderPaths(vault.folders, 'folderId', 'name', 'parentFolderId')
    for (const item of recordsOf(vault.items)) {
      const content = contentOf(item, into)
      if (listOf(item.files).length > 0) into.skip('Its attachments were not imported.', content.title)
      const around = {
        created: item.createTime,
        modified: item.modifyTime,
        pinned: item.pinned === true,
        trashed: Number(item.state) === 2,
        folder: paths.get(stringOf(item.folderId)),
      }
      into.add(content, around, vault.name)
    }
  }
  return into.result()
}
function parseProtonCsv(text: string): Imported {
  const read: Parameters<typeof fromCsv>[2] = ({ cell, has }, into) => {
    const [type, title, note] = [cell('type'), cell('name'), cell('note')]
    const [email, username] = [cell('email'), cell('username')]
    const inNote = recordIn(jsonIn(note)) ?? { note }
    const contentIn = () => {
      switch (type) {
        case '':
        case 'login': {
          const person = has('email') ? { email, username } : { email: username }
          const urls = urlsOf(jsonIn(cell('autofillUrls')), cell('url').split(/,\s*|\r?\n/))
          return loginOf({ title, note, ...person, password: cell('password'), totp: cell('totp'), urls })
        }
        case 'creditCard':
          return cardFrom({ title, note: inNote.note }, inNote)
        case 'identity':
          return identityFrom({ title, note: inNote.note }, inNote)
        case 'alias':
          return aliasOf({ title, note, address: email || username })
        default:
          if (type !== 'note') into.skip(`Kept as a note: a Proton Pass CSV holds only the note of a "${type}".`, title)
          return noteOf(title, note)
      }
    }
    into.add(contentIn(), { created: cell('createTime'), modified: cell('modifyTime') }, cell('vault'))
  }
  return fromCsv(text, NAME, read, 'name', 'password')
}
