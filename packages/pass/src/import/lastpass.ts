import { expiryOf, yearMonthOf } from '../card'
import { jsonIn } from '../shape'
import type { Content, Field, IdentityKey } from '../types'
import {
  type Collector,
  cardOf,
  fieldOf,
  fromCsv,
  identityOf,
  joined,
  loginOf,
  noteOf,
  recordOf,
  sshOf,
  urlsIn,
  valuesOf,
  wifiOf,
  type Row,
} from './build'
import type { Imported } from './types'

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
const STREET = ['Address 1', 'Address 2', 'Address 3']
const UNUSED = ['Language', 'NoteType', 'Notes']
const KEY = /^([A-Za-z][A-Za-z0-9 /'.#()&-]{0,48}):(.*)$/
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function parseLastPass(text: string): Imported {
  const read = ({ cell }: Row, into: Collector) => {
    const folder = cell('grouping').trim().replace(/\\/g, '/')
    into.add(contentOf(cell, into), { pinned: cell('fav') === '1', folder: folder === '(none)' ? null : folder })
  }
  return fromCsv(text, 'LastPass', read, 'url', 'password', 'extra')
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
  const { num, ext } = recordOf(jsonIn(value))
  return num === undefined ? value : joined([num, ext], ' ')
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
function contentOf(cell: Row['cell'], into: Collector): Content {
  const [title, extra, url] = [cell('name'), cell('extra'), cell('url')]
  const person = { username: cell('username'), password: cell('password'), totp: cell('totp') }
  if (url.trim() !== NOTE_URL) return loginOf({ title, note: extra, ...person, urls: urlsIn(url) })
  const values = noteValuesOf(extra)
  return values === null ? noteOf(title, extra) : noteContent(title, values, into)
}
function noteContent(title: unknown, values: ReadonlyMap<string, string>, into: Collector): Content {
  const get = (key: string): string => values.get(key)?.trim() ?? ''
  const rest = (...used: string[]): Field[] =>
    [...values]
      .filter(([key, value]) => ![...used, ...UNUSED].includes(key) && value.trim() !== '')
      .map(([key, value]) =>
        fieldOf(key, value, /password|passphrase|pin|security code/i.test(key) ? 'hidden' : 'text'),
      )
  const type = get('NoteType')
  const shared = { title, note: values.get('Notes') }
  switch (type) {
    case 'Credit Card':
      return cardOf({
        ...shared,
        holder: get('Name on Card'),
        number: get('Number'),
        code: get('Security Code'),
        expiry: lastPassExpiry(get('Expiration Date')),
        fields: rest('Name on Card', 'Number', 'Security Code', 'Expiration Date', 'Type'),
      })
    case 'Address':
      return identityOf({
        ...shared,
        values: {
          ...valuesOf(Object.fromEntries(values), IDENTITY),
          phone: phoneOf(get('Phone')),
          secondPhone: phoneOf(get('Mobile Phone')),
          birthdate: birthdayOf(get('Birthday')),
          street: joined(STREET.map(get), '\n'),
        },
        extra: rest(...Object.keys(IDENTITY), ...STREET).map((one) => ({ ...one, value: phoneOf(one.value) })),
      })
    case 'SSH Key': {
      const pair = { privateKey: values.get('Private Key'), publicKey: get('Public Key') }
      return sshOf({ ...shared, ...pair, fields: rest('Private Key', 'Public Key') })
    }
    case 'Wi-Fi Password': {
      const network = { ssid: get('SSID'), password: get('Password'), security: get('Authentication') }
      return wifiOf({ ...shared, ...network, fields: rest('SSID', 'Password', 'Authentication') })
    }
    default:
      if (type !== 'Generic') into.skip(`Kept as a note: Orden has no kind for LastPass's "${type}".`, title)
      return noteOf(title, shared.note, rest())
  }
}
