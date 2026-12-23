import { expiryOf, yearMonthOf } from '../card'
import { jsonIn } from '../shape'
import type { Content, Field, IdentityKey } from '../types'
import {
  Collector,
  ImportError,
  cardOf,
  fieldOf,
  identityOf,
  itemOf,
  loginOf,
  noteOf,
  recordOf,
  sshOf,
  stringOf,
  urlsIn,
  valuesOf,
  wifiOf,
} from './build'
import { csvRecords, type CsvRecord } from './csv'
import type { Imported } from './types'

const NAME = 'LastPass'
const NOTE_URL = 'http://sn'
const IDENTITY: Record<string, IdentityKey> = {
  'First Name': 'firstName',
  'Middle Name': 'middleName',
  'Last Name': 'lastName',
  Gender: 'gender',
  Birthday: 'birthdate',
  Company: 'company',
  'City / Town': 'city',
  County: 'county',
  State: 'state',
  'Zip / Postal Code': 'zip',
  Country: 'country',
  'Email Address': 'email',
  Phone: 'phone',
  'Mobile Phone': 'secondPhone',
}
const KNOWN = ['Credit Card', 'Address', 'SSH Key', 'Wi-Fi Password', 'Generic']
const STREET = ['Address 1', 'Address 2', 'Address 3']
const UNUSED = ['Language', 'NoteType', 'Notes']
const KEY = /^([A-Za-z][A-Za-z0-9 /'.#()&-]{0,48}):(.*)$/
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function parseLastPass(text: string): Imported {
  const rows = csvRecords(text)
  const first = rows[0]
  if (first && !('url' in first && 'password' in first && 'extra' in first)) {
    throw new ImportError('This is not a LastPass CSV export.')
  }
  const into = new Collector(NAME)
  for (const row of rows) {
    const content = contentOf(row, into)
    into.add(itemOf(content, { pinned: row.fav === '1', folder: folderOf(row.grouping ?? '') }))
  }
  return into.result()
}
function folderOf(grouping: string): string | null {
  const folder = grouping.trim().replace(/\\/g, '/')
  return folder === '(none)' ? null : folder
}
function goesOn(key: string, value: string): boolean {
  return key === 'Notes' || (value.includes('-----BEGIN') && !value.includes('-----END'))
}
function noteValuesOf(extra: string): Map<string, string> | null {
  const values = new Map<string, string>()
  let last = ''
  for (const line of extra.split(/\r?\n/)) {
    const [, key = '', value = ''] = (goesOn(last, values.get(last) ?? '') ? null : KEY.exec(line)) ?? []
    values.set(key || last, key === '' ? `${values.get(last) ?? ''}\n${line}` : value)
    last = key || last
    if (!values.has('NoteType')) return null
  }
  return values
}
function phoneOf(value: string): string {
  const phone = recordOf(jsonIn(value))
  if (phone.num === undefined) return value
  return [stringOf(phone.num), stringOf(phone.ext)].filter((one) => one !== '').join(' ')
}
function monthNumberOf(text: string): string {
  if (/^\d{1,2}$/.test(text)) return text
  const at = MONTHS.indexOf(text.slice(0, 3).toLowerCase())
  return at < 0 ? '' : String(at + 1)
}
function birthdayOf(value: string): string {
  const [month = '', day = '', year = '', ...more] = value.split(',').map((one) => one.trim())
  const known = more.length === 0 && /^\d{1,2}$/.test(day) && /^\d{4}$/.test(year)
  const yearMonth = yearMonthOf(year, monthNumberOf(month))
  return known && yearMonth !== '' ? `${yearMonth}-${day.padStart(2, '0')}` : value
}
function lastPassExpiry(value: string): string {
  const [month = '', year = ''] = value.split(',').map((one) => one.trim())
  return yearMonthOf(year, monthNumberOf(month)) || expiryOf(value)
}
function contentOf(row: CsvRecord, into: Collector): Content {
  const title = row.name ?? ''
  const extra = row.extra ?? ''
  const url = (row.url ?? '').trim()
  if (url !== NOTE_URL) {
    return loginOf({
      title,
      note: extra,
      username: row.username ?? '',
      password: row.password ?? '',
      totp: row.totp ?? '',
      urls: urlsIn(url),
    })
  }
  const values = noteValuesOf(extra)
  return values === null ? noteOf(title, extra) : noteContent(title, values, into)
}
function noteContent(title: string, values: ReadonlyMap<string, string>, into: Collector): Content {
  const get = (key: string): string => values.get(key)?.trim() ?? ''
  const rest = (...used: string[]): Field[] =>
    [...values]
      .filter(([key, value]) => ![...used, ...UNUSED].includes(key) && value.trim() !== '')
      .map(([key, value]) =>
        fieldOf(key, value, /password|passphrase|pin|security code/i.test(key) ? 'hidden' : 'text'),
      )
  const type = get('NoteType')
  const note = values.get('Notes') ?? ''
  if (!KNOWN.includes(type)) into.skip(`Kept as a note: Orden has no kind for LastPass's "${type}".`, title)
  switch (type) {
    case 'Credit Card':
      return cardOf({
        title,
        note,
        holder: get('Name on Card'),
        number: get('Number'),
        code: get('Security Code'),
        expiry: lastPassExpiry(get('Expiration Date')),
        fields: rest('Name on Card', 'Number', 'Security Code', 'Expiration Date', 'Type'),
      })
    case 'Address':
      return identityOf({
        title,
        note,
        values: {
          ...valuesOf(Object.fromEntries(values), IDENTITY),
          phone: phoneOf(get('Phone')),
          secondPhone: phoneOf(get('Mobile Phone')),
          birthdate: birthdayOf(get('Birthday')),
          street: STREET.map(get)
            .filter((one) => one !== '')
            .join('\n'),
        },
        extra: rest(...Object.keys(IDENTITY), ...STREET).map((one) => ({ ...one, value: phoneOf(one.value) })),
      })
    case 'SSH Key':
      return sshOf({
        title,
        note,
        privateKey: values.get('Private Key') ?? '',
        publicKey: get('Public Key'),
        fields: rest('Private Key', 'Public Key'),
      })
    case 'Wi-Fi Password':
      return wifiOf({
        title,
        note,
        ssid: get('SSID'),
        password: get('Password'),
        security: get('Authentication'),
        fields: rest('SSID', 'Password', 'Authentication'),
      })
    default:
      return noteOf(title, note, rest())
  }
}
