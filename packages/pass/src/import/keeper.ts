import { recordIn, type Fields } from '../shape'
import type { Content, FieldKind, IdentityKey } from '../types'
import {
  Collector,
  cardOf,
  dayOf,
  fieldKindOf,
  fieldsOf,
  identityOf,
  joined,
  jsonOf,
  loginOf,
  noteOf,
  recordOf,
  recordsOf,
  sshOf,
  stringOf,
  wifiOf,
  type Extra,
  type IdentityEntry,
  type IdentityValues,
} from './build'
import { csvRows } from './csv'
import type { Imported } from './types'

interface Custom {
  type: string
  label: string
  value: unknown
}
const IDENTITY_TYPES = new Set(
  `address contact passport driverLicense ssnCard birthCertificate
  healthInsurance membership`.split(/\s+/),
)
const ACCOUNT_NUMBERS: Record<string, IdentityKey> = { passport: 'passport', driverLicense: 'license', ssnCard: 'ssn' }
const HIDDEN_TYPES = new Set(['secret', 'pinCode', 'password', 'accountNumber', 'licenseNumber'])
const DATE_TYPES = new Set(['date', 'birthDate', 'expirationDate'])
function keeperFolderOf(path: string): string {
  return path
    .split(/(?<!\\)\\(?!\\)/)
    .map((part) => part.replace(/\\\\/g, '\\').trim())
    .filter((part) => part !== '')
    .join('/')
}
function customsOf(fields: unknown): Custom[] {
  return Object.entries(recordOf(fields)).map(([key, value]) => {
    const match = /^\$([A-Za-z]+)(?::(.*?))?(?::\d+)?$/.exec(key)
    return match ? { type: match[1] ?? '', label: match[2] ?? '', value } : { type: 'text', label: key, value }
  })
}
function labelOf(custom: Custom): string {
  if (custom.label !== '') return custom.label
  const words = custom.type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return `${words[0]?.toUpperCase() ?? ''}${words.slice(1)}`
}
function textOfValue(type: string, value: unknown): string {
  if (DATE_TYPES.has(type) && typeof value === 'number') return dayOf(value)
  if (Array.isArray(value))
    return joined(
      value.map((one) => textOfValue(type, one)),
      ', ',
    )
  const record = recordIn(value)
  return record === null ? stringOf(value) : joined(Object.values(record), ' ')
}
function kindOf(type: string): FieldKind {
  if (HIDDEN_TYPES.has(type)) return 'hidden'
  if (DATE_TYPES.has(type)) return 'date'
  return type === 'oneTimeCode' ? 'totp' : fieldKindOf(type)
}
function extraOf(custom: Custom): Extra {
  return { name: labelOf(custom), value: textOfValue(custom.type, custom.value), kind: kindOf(custom.type) }
}
function placesOf(custom: Custom, type: string): IdentityValues {
  const one = recordOf(custom.value)
  const text = textOfValue(custom.type, custom.value)
  switch (custom.type) {
    case 'name':
      return { firstName: one.first, middleName: one.middle, lastName: one.last }
    case 'address': {
      const { city, state, zip, country } = one
      return { city, state, zip, country, street: joined([one.street1, one.street2], ', ') }
    }
    case 'phone':
      return { phone: joined([one.number, one.ext], ' ') || text }
    case 'email':
      return { email: text }
    case 'birthDate':
      return { birthdate: text }
    case 'accountNumber':
      return ACCOUNT_NUMBERS[type] ? { [ACCOUNT_NUMBERS[type]]: text } : {}
    default:
      return custom.type === 'text' && custom.label.toLowerCase() === 'company' ? { company: text } : {}
  }
}
const valuesIn = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])
function identityEntries(custom: Custom, type: string): IdentityEntry[] {
  const values = valuesIn(custom.value).map((value) => ({ ...custom, value }))
  return values.map((one) => ({ ...extraOf(one), places: placesOf(one, type) }))
}
function contentOf(record: Fields, into: Collector): Content {
  const type = stringOf(record.$type) || 'login'
  const { title, notes: note, login: username, password } = record
  const customs: Custom[] = [
    { type: 'login', label: 'Username', value: username },
    { type: 'password', label: type === 'sshKeys' ? 'Passphrase' : 'Password', value: password },
    { type: 'url', label: 'URL', value: record.login_url },
    ...customsOf(record.custom_fields),
  ]
  const takeWhere = (is: (one: Custom) => boolean): unknown => {
    const at = customs.findIndex(is)
    return at < 0 ? undefined : customs.splice(at, 1)[0]?.value
  }
  const take = (wanted: string): unknown => takeWhere((one) => one.type === wanted)
  const takeLabel = (label: string): unknown => takeWhere((one) => one.label.toLowerCase() === label)
  const rest = () => fieldsOf(customs.map(extraOf))
  if (type === 'bankCard') {
    const { cardNumber: number, cardExpirationDate: expiry, cardSecurityCode: code } = recordOf(take('paymentCard'))
    const card = { holder: takeLabel('cardholdername'), number, expiry, code, pin: take('pinCode') }
    return cardOf({ title, note, ...card, fields: rest() })
  }
  if (IDENTITY_TYPES.has(type)) {
    return identityOf({ title, note, extra: customs.flatMap((one) => identityEntries(one, type)) })
  }
  if (type === 'sshKeys') {
    const { privateKey, publicKey } = recordOf(take('keyPair'))
    return sshOf({ title, note, privateKey, publicKey, fields: rest() })
  }
  if (type === 'wifiCredentials') {
    const network = { ssid: takeLabel('ssid'), password: take('password') }
    const security = textOfValue('wifiEncryption', take('wifiEncryption'))
    return wifiOf({ title, note, ...network, security, fields: rest() })
  }
  if (type === 'encryptedNotes') {
    return noteOf(title, [stringOf(note), textOfValue('note', take('note'))].filter(Boolean).join('\n\n'), rest())
  }
  if (type !== 'login' && !username && !password) {
    into.keptAsNote(type, title)
    return noteOf(title, note, rest())
  }
  if (type !== 'login') into.skip(`Kept as a login: Orden has no kind for Keeper's "${type}".`, title)
  const person = { username: take('login'), password: take('password') }
  const first = stringOf(take('url'))
  const totp = textOfValue('oneTimeCode', take('oneTimeCode')) || takeLabel('tfc:keeper')
  const isUrl = (one: Custom): boolean => one.type === 'url' && one.label === ''
  const others = customs.filter(isUrl).flatMap((one) => valuesIn(one.value))
  const fields = fieldsOf(customs.filter((one) => !isUrl(one)).map(extraOf))
  return loginOf({ title, note, ...person, totp, urls: [first, ...others.map(stringOf)], fields })
}
function parseKeeperJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  const into = new Collector('Keeper')
  const shared = new Map<string, string>()
  for (const folder of recordsOf(root.shared_folders)) {
    const path = stringOf(folder.path)
    shared.set(stringOf(folder.uid), keeperFolderOf(path)).set(path, keeperFolderOf(path))
  }
  for (const record of recordsOf(root.records)) {
    const [place = {}] = recordsOf(record.folders)
    const vault = stringOf(place.shared_folder)
    const around = { modified: record.last_modified, folder: keeperFolderOf(stringOf(place.folder)) }
    into.add(contentOf(record, into), around, vault && (shared.get(vault) ?? keeperFolderOf(vault)))
  }
  return into.result()
}
function parseKeeperCsv(text: string): Imported {
  const into = new Collector('Keeper')
  for (const row of csvRows(text)) {
    if (row.length < 6) continue
    const [folder = '', title, username, password, url = '', note, shared = '', ...more] = row
    let totp = ''
    const extra: Extra[] = []
    for (let at = 0; at + 1 < more.length; at += 2) {
      const [name, value = ''] = more.slice(at)
      if (name === 'TFC:Keeper' || name === '$oneTimeCode') totp = value
      else extra.push({ name, value })
    }
    const content = loginOf({ title, username, password, urls: [url], note, totp, fields: fieldsOf(extra) })
    into.add(content, { folder: keeperFolderOf(folder) }, keeperFolderOf(shared))
  }
  return into.result()
}
export function parseKeeper(text: string): Imported {
  return text.trimStart().startsWith('{') ? parseKeeperJson(text) : parseKeeperCsv(text)
}
