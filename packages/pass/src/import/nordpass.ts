import { jsonIn } from '../shape'
import {
  cardOf,
  fieldKindOf,
  fieldsOf,
  fromCsv,
  identityOf,
  loginOf,
  noteOf,
  recordsOf,
  stringOf,
  textsOf,
} from './build'
import type { Imported } from './types'

export function parseNordPass(text: string): Imported {
  return fromCsv(text, 'NordPass', ({ cell }, into) => {
    const type = cell('type')
    if (type === 'folder') return
    const extra = recordsOf(jsonIn(cell('custom_fields'))).map((field) => ({
      name: stringOf(field.label) || field.name,
      value: field.value,
      kind: fieldKindOf(stringOf(field.type)),
    }))
    const shared = { title: cell('name'), note: cell('note') }
    const fields = fieldsOf(extra)
    const contentOf = () => {
      switch (type) {
        case 'password':
        case 'login': {
          const urls = [cell('url'), ...textsOf(jsonIn(cell('additional_urls')))]
          const person = { username: cell('username'), email: cell('email'), password: cell('password') }
          return loginOf({ ...shared, ...person, urls, fields })
        }
        case 'credit_card':
          return cardOf({
            ...shared,
            holder: cell('cardholdername'),
            number: cell('cardnumber'),
            code: cell('cvc'),
            pin: cell('pin'),
            expiry: cell('expirydate'),
            fields: [...fieldsOf([{ name: 'ZIP', value: cell('zipcode') }]), ...fields],
          })
        case 'identity': {
          const place = { street: cell('address1'), floor: cell('address2'), zip: cell('zipcode'), city: cell('city') }
          const person = { fullName: cell('full_name'), email: cell('email'), phone: cell('phone_number') }
          const values = { ...person, ...place, state: cell('state'), country: cell('country') }
          return identityOf({ ...shared, values, extra })
        }
        default:
          if (type !== 'note') into.keptAsNote(type || 'item', shared.title)
          return noteOf(shared.title, shared.note, fields)
      }
    }
    into.add(contentOf(), { folder: cell('folder') })
  })
}
