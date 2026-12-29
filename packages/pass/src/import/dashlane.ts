import { yearMonthOf } from '../card'
import type { Content, IdentityKey } from '../types'
import {
  Collector,
  cardOf,
  fieldsOf,
  identityOf,
  joined,
  loginOf,
  notCsvOf,
  noteOf,
  pick,
  textOf,
  type Extra,
  type Files,
} from './build'
import { csvHeader, csvRecords } from './csv'
import type { Imported } from './types'

type Cell = (...names: string[]) => string
const shown = (name: string, value: string): Extra => ({ name, value, kind: 'text' })
function credential(cell: Cell): Content {
  const [username = '', ...others] = [cell('username'), cell('username2'), cell('username3')].filter(Boolean)
  return loginOf({
    title: cell('title'),
    username,
    password: cell('password'),
    urls: [cell('url')],
    note: cell('note'),
    totp: cell('otpUrl', 'otpSecret'),
    fields: fieldsOf(others.map((value, i) => shown(`Username ${String(i + 2)}`, value))),
  })
}
function payment(cell: Cell): Content {
  const [title, note] = [cell('account_name'), cell('note')]
  const holder = cell('account_holder')
  const bank = cell('issuing_bank')
  const country = shown('Country', cell('country'))
  if (cell('cc_number') !== '' || cell('type') === 'payment_card') {
    const expiry = yearMonthOf(cell('expiration_year'), cell('expiration_month'))
    const fields = fieldsOf([shown('Issuing bank', bank), country])
    return cardOf({ title, note, holder, number: cell('cc_number'), code: cell('code'), expiry, fields })
  }
  const fields = fieldsOf([
    shown('Account holder', holder),
    { name: 'Account number', value: cell('account_number'), kind: 'hidden' },
    shown('Routing number', cell('routing_number')),
    shown('Bank', bank),
    country,
  ])
  return noteOf(title, note, fields)
}
const ID_KEYS: Record<string, IdentityKey> = {
  passport: 'passport',
  license: 'license',
  driver_license: 'license',
  social_security: 'ssn',
}
function idDocument(cell: Cell): Content {
  const [type, fullName, number] = [cell('type'), cell('name'), cell('number')]
  const key = ID_KEYS[type]
  const label = type.replace(/_/g, ' ') || 'ID'
  return identityOf({
    title: `${label.charAt(0).toUpperCase()}${label.slice(1)}${fullName ? ` (${fullName})` : ''}`,
    values: { fullName, ...(key && { [key]: number }) },
    extra: [
      shown(`${label} number`, key ? '' : number),
      { name: 'Issued', value: cell('issue_date'), kind: 'date' },
      { name: 'Expires', value: cell('expiration_date'), kind: 'date' },
      shown('Place of issue', cell('place_of_issue')),
      shown('State', cell('state')),
    ],
  })
}
function personal(cell: Cell): Content {
  return identityOf({
    title: cell('item_name'),
    values: {
      firstName: cell('first_name'),
      middleName: cell('middle_name'),
      lastName: cell('last_name'),
      birthdate: cell('date_of_birth'),
      email: cell('email'),
      phone: cell('phone_number'),
      street: joined([cell('address'), cell('address_building'), cell('address_apartment')], ', '),
      floor: cell('address_floor'),
      zip: cell('zip'),
      city: cell('city'),
      state: cell('state'),
      country: cell('country'),
      jobTitle: cell('job_title'),
      website: cell('url'),
    },
    extra: [
      shown('Title', cell('title')),
      shown('Login', cell('login')),
      shown('Place of birth', cell('place_of_birth')),
      shown('Recipient', cell('address_recipient')),
      { name: 'Door code', value: cell('address_door_code'), kind: 'hidden' },
    ],
  })
}
function readerFor(header: readonly string[]): ((cell: Cell) => Content) | null {
  const has = (...names: string[]): boolean => names.every((name) => header.includes(name))
  if (has('username', 'password', 'url')) return credential
  if (has('cc_number') || has('account_holder')) return payment
  if (has('place_of_issue') || has('number', 'issue_date')) return idDocument
  if (has('first_name') || has('address_recipient') || has('phone_number')) return personal
  return has('title', 'note') ? (cell) => noteOf(cell('title'), cell('note')) : null
}
export function parseDashlane(data: string | Files): Imported {
  const into = new Collector('Dashlane')
  const files: [string, string | Uint8Array][] =
    typeof data === 'string' ? [['Dashlane.csv', data]] : Object.entries(data)
  for (const [path, held] of files.sort(([a], [b]) => a.localeCompare(b))) {
    const name = path.split('/').pop() ?? path
    if (!name.toLowerCase().endsWith('.csv')) continue
    const text = typeof held === 'string' ? held : textOf(held)
    const read = readerFor(csvHeader(text))
    if (!read && typeof data === 'string') throw notCsvOf('Dashlane')
    if (!read) into.skip('Orden does not know this Dashlane file.', name)
    else {
      const rows = csvRecords(text).map(
        (row): Cell =>
          (...names) =>
            pick(row, ...names),
      )
      into.each(
        rows,
        (cell) => cell('title', 'account_name', 'item_name', 'name'),
        (cell) => ({ content: read(cell), folder: cell('category') }),
      )
    }
  }
  return into.result()
}
