import { recordIn } from '../shape'
import type { FieldKind, IdentityKey } from '../types'
import {
  Collector,
  type Extra,
  type IdentityEntry,
  type IdentityValues,
  cardOf,
  dateOf,
  dayOf,
  fieldKindOf,
  fieldsOf,
  identityOf,
  itemOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  recordOf,
  sshOf,
  stringOf,
  valuesOf,
  wifiOf,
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
    return value
      .map((one) => textOfValue(type, one))
      .filter(Boolean)
      .join(', ')
  const record = recordIn(value)
  return record === null ? stringOf(value) : Object.values(record).map(stringOf).filter(Boolean).join(' ')
}
function extraOf(custom: Custom): Extra {
  const kind: FieldKind = HIDDEN_TYPES.has(custom.type)
    ? 'hidden'
    : DATE_TYPES.has(custom.type)
      ? 'date'
      : custom.type === 'oneTimeCode'
        ? 'totp'
        : fieldKindOf(custom.type)
  return { name: labelOf(custom), value: textOfValue(custom.type, custom.value), kind }
}
function placesOf(custom: Custom, type: string): IdentityValues {
  const one = recordOf(custom.value)
  const text = textOfValue(custom.type, custom.value)
  switch (custom.type) {
    case 'name':
      return valuesOf(one, { first: 'firstName', middle: 'middleName', last: 'lastName' })
    case 'address':
      return {
        ...valuesOf(one, { city: 'city', state: 'state', zip: 'zip', country: 'country' }),
        street: [one.street1, one.street2].map(stringOf).filter(Boolean).join(', '),
      }
    case 'phone':
      return { phone: [one.number, one.ext].map(stringOf).filter(Boolean).join(' ') || text }
    case 'email':
      return { email: text }
    case 'birthDate':
      return { birthdate: text }
    case 'accountNumber': {
      const place = ACCOUNT_NUMBERS[type]
      return place ? { [place]: text } : {}
    }
    default:
      return custom.type === 'text' && custom.label.toLowerCase() === 'company' ? { company: text } : {}
  }
}
function identityEntries(custom: Custom, type: string): IdentityEntry[] {
  const values: unknown[] = Array.isArray(custom.value) ? custom.value : [custom.value]
  return values.map((value) => ({ ...custom, value })).map((one) => ({ ...extraOf(one), places: placesOf(one, type) }))
}
function recordInto(into: Collector, raw: unknown, sharedFolders: Map<string, string>): void {
  const record = recordOf(raw)
  const type = stringOf(record.$type) || 'login'
  const title = stringOf(record.title)
  const note = stringOf(record.notes)
  const login = stringOf(record.login)
  const password = stringOf(record.password)
  const customs: Custom[] = [
    { type: 'login', label: 'Username', value: login },
    { type: 'password', label: type === 'sshKeys' ? 'Passphrase' : 'Password', value: password },
    { type: 'url', label: 'URL', value: record.login_url },
    ...customsOf(record.custom_fields),
  ]
  const placeOf = listOf(record.folders).map(recordOf)[0] ?? {}
  const folderPath = stringOf(placeOf.folder)
  const shared = stringOf(placeOf.shared_folder)
  const parts = { modified: dateOf(record.last_modified), folder: keeperFolderOf(folderPath) }
  const vault = shared === '' ? '' : (sharedFolders.get(shared) ?? keeperFolderOf(shared))
  const take = (wanted: string): Custom | undefined => {
    const at = customs.findIndex((one) => one.type === wanted)
    return at < 0 ? undefined : customs.splice(at, 1)[0]
  }
  const takeLabel = (label: string): string => {
    const at = customs.findIndex((one) => one.label.toLowerCase() === label)
    return at < 0 ? '' : stringOf(customs.splice(at, 1)[0]?.value)
  }
  const add = (content: Parameters<typeof itemOf>[0]): void => {
    into.add(itemOf(content, parts), vault)
  }
  if (type === 'bankCard') {
    const card = recordOf(take('paymentCard')?.value)
    const holder = takeLabel('cardholdername')
    add(
      cardOf({
        title,
        note,
        holder,
        number: stringOf(card.cardNumber),
        expiry: stringOf(card.cardExpirationDate),
        code: stringOf(card.cardSecurityCode),
        pin: stringOf(take('pinCode')?.value),
        fields: fieldsOf(customs.map(extraOf)),
      }),
    )
    return
  }
  if (IDENTITY_TYPES.has(type)) {
    add(identityOf({ title, note, extra: customs.flatMap((one) => identityEntries(one, type)) }))
    return
  }
  if (type === 'sshKeys') {
    const pair = recordOf(take('keyPair')?.value)
    add(
      sshOf({
        title,
        note,
        privateKey: stringOf(pair.privateKey),
        publicKey: stringOf(pair.publicKey),
        fields: fieldsOf(customs.map(extraOf)),
      }),
    )
    return
  }
  if (type === 'wifiCredentials') {
    const ssid = takeLabel('ssid')
    take('password')
    const security = textOfValue('wifiEncryption', take('wifiEncryption')?.value)
    add(wifiOf({ title, note, ssid, password, security, fields: fieldsOf(customs.map(extraOf)) }))
    return
  }
  if (type === 'encryptedNotes') {
    const body = take('note')
    const text = [note, textOfValue('note', body?.value)].filter(Boolean).join('\n\n')
    add(noteOf(title, text, fieldsOf(customs.map(extraOf))))
    return
  }
  if (type === 'login' || login !== '' || password !== '') {
    take('login')
    take('password')
    const urls = [stringOf(take('url')?.value)]
    let totp = textOfValue('oneTimeCode', take('oneTimeCode')?.value)
    const extra: Extra[] = []
    for (const custom of customs) {
      if (custom.type === 'url' && custom.label === '')
        urls.push(...(Array.isArray(custom.value) ? custom.value : [custom.value]).map(stringOf))
      else if (custom.label === 'TFC:Keeper' && totp === '') totp = stringOf(custom.value)
      else extra.push(extraOf(custom))
    }
    add(loginOf({ title, note, username: login, password, totp, urls, fields: fieldsOf(extra) }))
    if (type !== 'login') into.skip(`Kept as a login: Orden has no kind for Keeper's "${type}".`, title)
    return
  }
  add(noteOf(title, note, fieldsOf(customs.map(extraOf))))
  into.keptAsNote(type, title)
}
function parseKeeperJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  const into = new Collector('Keeper')
  const shared = new Map<string, string>()
  for (const one of listOf(root.shared_folders)) {
    const folder = recordOf(one)
    const uid = stringOf(folder.uid)
    const path = keeperFolderOf(stringOf(folder.path))
    if (uid !== '') shared.set(uid, path)
    if (path !== '') shared.set(stringOf(folder.path), path)
  }
  for (const record of listOf(root.records)) recordInto(into, record, shared)
  return into.result()
}
function parseKeeperCsv(text: string): Imported {
  const into = new Collector('Keeper')
  for (const row of csvRows(text)) {
    if (row.length < 6) continue
    const [folder = '', title = '', login = '', password = '', url = '', note = '', shared = ''] = row
    let totp = ''
    const extra: Extra[] = []
    for (let at = 7; at + 1 < row.length; at += 2) {
      const name = row[at] ?? ''
      const value = row[at + 1] ?? ''
      if (name === 'TFC:Keeper' || name === '$oneTimeCode') totp = value
      else extra.push({ name, value })
    }
    const content = loginOf({
      title,
      username: login,
      password,
      urls: [url],
      note,
      totp,
      fields: fieldsOf(extra),
    })
    into.add(itemOf(content, { folder: keeperFolderOf(folder) }), keeperFolderOf(shared))
  }
  return into.result()
}
export function parseKeeper(text: string): Imported {
  return text.trimStart().startsWith('{') ? parseKeeperJson(text) : parseKeeperCsv(text)
}
