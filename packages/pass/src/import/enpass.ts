import type { Fields } from '../shape'
import type { Content, IdentityKey } from '../types'
import {
  Collector,
  cardOf,
  fieldKindOf,
  fieldsOf,
  folderPaths,
  identityOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  recordOf,
  recordsOf,
  stringOf,
  type Extra,
} from './build'
import type { Imported } from './types'

interface EnpassField extends Extra {
  type: string
  label: string
  value: string
}
const IDENTITY_LABELS: Record<string, IdentityKey> = {
  'full name': 'fullName',
  name: 'fullName',
  'first name': 'firstName',
  'middle name': 'middleName',
  'last name': 'lastName',
  birthday: 'birthdate',
  'date of birth': 'birthdate',
  gender: 'gender',
  email: 'email',
  phone: 'phone',
  mobile: 'phone',
  street: 'street',
  address: 'street',
  city: 'city',
  state: 'state',
  zip: 'zip',
  'postal code': 'zip',
  country: 'country',
  company: 'company',
  'job title': 'jobTitle',
  occupation: 'jobTitle',
  website: 'website',
}
function fieldsIn(item: Fields): EnpassField[] {
  const written = recordsOf(item.fields).filter((one) => !one.deleted && one.type !== 'section' && stringOf(one.value))
  return written.map((one) => {
    const kind = fieldKindOf(stringOf(one.type))
    const label = stringOf(one.label)
    return {
      type: stringOf(one.type),
      label,
      name: label || one.type,
      value: stringOf(one.value),
      kind: kind === 'text' && one.sensitive ? 'hidden' : kind,
    }
  })
}
function placesOf(field: EnpassField) {
  const key = IDENTITY_LABELS[field.label.trim().toLowerCase()]
  return key ? { [key]: field.value } : {}
}
function contentOf(item: Fields, into: Collector): Content {
  const category = stringOf(item.category)
  const { title, note } = item
  const fields = fieldsIn(item)
  const take = (type: string): string | undefined => {
    const at = fields.findIndex((one) => one.type === type)
    return at < 0 ? undefined : fields.splice(at, 1)[0]?.value
  }
  if (category === 'creditcard') {
    const card = { holder: take('ccName'), number: take('ccNumber'), code: take('ccCvc'), pin: take('ccPin') }
    return cardOf({ title, note, ...card, expiry: take('ccExpiry'), fields: fieldsOf(fields) })
  }
  if (category === 'identity') {
    return identityOf({ title, note, extra: fields.map((one) => ({ ...one, places: placesOf(one) })) })
  }
  const isLogin = category === 'login' || category === 'password'
  if (isLogin || (category !== 'note' && fields.some((one) => one.type === 'password' || one.type === 'username'))) {
    if (!isLogin) into.skip(`Kept as a login: Orden has no kind for Enpass's "${category}".`, title)
    const login = { username: take('username'), email: take('email'), password: take('password'), totp: take('totp') }
    const urls = fields.filter((one) => one.type === 'url').map((one) => one.value)
    return loginOf({ title, note, ...login, urls, fields: fieldsOf(fields.filter((one) => one.type !== 'url')) })
  }
  if (category !== 'note') into.keptAsNote(category || 'item', title)
  return noteOf(title, note, fieldsOf(fields))
}
export function parseEnpass(text: string): Imported {
  const root = recordOf(jsonOf(text))
  const into = new Collector('Enpass')
  const paths = folderPaths(root.folders, 'uuid', 'title', 'parent_uuid')
  for (const item of recordsOf(root.items)) {
    if (listOf(item.attachments).length) into.skip('Its attachments did not come in.', item.title)
    into.add(contentOf(item, into), {
      created: item.createdAt,
      modified: item.updated_at,
      pinned: Boolean(item.favorite),
      trashed: Boolean(item.trashed),
      folder: paths.get(stringOf(listOf(item.folders)[0])),
    })
  }
  return into.result()
}
