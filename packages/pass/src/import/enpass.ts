import type { Fields } from '../shape'
import type { Content, IdentityKey } from '../types'
import {
  Collector,
  type Extra,
  type IdentityValues,
  cardOf,
  dateOf,
  fieldKindOf,
  fieldsOf,
  folderPaths,
  identityOf,
  itemOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  recordOf,
  stringOf,
} from './build'
import type { Imported } from './types'

interface EnpassField {
  label: string
  type: string
  value: string
  sensitive: boolean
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
  return listOf(item.fields)
    .map(recordOf)
    .filter((one) => !one.deleted && stringOf(one.type) !== 'section')
    .map((one) => ({
      label: stringOf(one.label),
      type: stringOf(one.type),
      value: stringOf(one.value),
      sensitive: Boolean(one.sensitive),
    }))
    .filter((one) => one.value !== '')
}
function extraOf(field: EnpassField): Extra {
  const kind = fieldKindOf(field.type)
  return {
    name: field.label || field.type,
    value: field.value,
    kind: kind === 'text' && field.sensitive ? 'hidden' : kind,
  }
}
function takeFirst(fields: EnpassField[], type: string): string {
  const at = fields.findIndex((one) => one.type === type)
  return at < 0 ? '' : (fields.splice(at, 1)[0]?.value ?? '')
}
function identityIn(shared: { title: string; note: string }, fields: readonly EnpassField[]): Content {
  const values: IdentityValues = {}
  const extra: Extra[] = []
  for (const field of fields) {
    const key = IDENTITY_LABELS[field.label.trim().toLowerCase()]
    if (key !== undefined && values[key] === undefined) values[key] = field.value
    else extra.push(extraOf(field))
  }
  return identityOf({ ...shared, values, extra })
}
function contentOf(item: Fields, into: Collector): Content {
  const category = stringOf(item.category)
  const title = stringOf(item.title)
  const note = stringOf(item.note)
  const fields = fieldsIn(item)
  if (category === 'creditcard') {
    return cardOf({
      title,
      note,
      holder: takeFirst(fields, 'ccName'),
      number: takeFirst(fields, 'ccNumber'),
      code: takeFirst(fields, 'ccCvc'),
      pin: takeFirst(fields, 'ccPin'),
      expiry: takeFirst(fields, 'ccExpiry'),
      fields: fieldsOf(fields.map(extraOf)),
    })
  }
  if (category === 'identity') return identityIn({ title, note }, fields)
  const isLogin = category === 'login' || category === 'password'
  if (isLogin || (category !== 'note' && fields.some((one) => one.type === 'password' || one.type === 'username'))) {
    if (!isLogin) into.skip(`Kept as a login: Orden has no kind for Enpass's "${category}".`, title)
    return loginOf({
      title,
      note,
      username: takeFirst(fields, 'username'),
      email: takeFirst(fields, 'email'),
      password: takeFirst(fields, 'password'),
      totp: takeFirst(fields, 'totp'),
      urls: fields.filter((one) => one.type === 'url').map((one) => one.value),
      fields: fieldsOf(fields.filter((one) => one.type !== 'url').map(extraOf)),
    })
  }
  if (category !== 'note') into.keptAsNote(category || 'item', title)
  return noteOf(title, note, fieldsOf(fields.map(extraOf)))
}
export function parseEnpass(text: string): Imported {
  const root = recordOf(jsonOf(text))
  const into = new Collector('Enpass')
  const folders = listOf(root.folders).map(recordOf)
  const paths = folderPaths(
    folders.map((folder) => ({
      id: stringOf(folder.uuid),
      name: stringOf(folder.title),
      parent: stringOf(folder.parent_uuid),
    })),
  )
  for (const item of listOf(root.items).map(recordOf)) {
    if (listOf(item.attachments).length) into.skip('Its attachments did not come in.', stringOf(item.title))
    into.add(
      itemOf(contentOf(item, into), {
        created: dateOf(item.createdAt),
        modified: dateOf(item.updated_at),
        pinned: Boolean(item.favorite),
        trashed: Boolean(item.trashed),
        folder: paths.get(stringOf(listOf(item.folders)[0])) ?? null,
      }),
    )
  }
  return into.result()
}
