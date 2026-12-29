import { yearMonthOf } from '../card'
import { refused, type Fields } from '../shape'
import type { Content, Field, FieldKind, IdentityKey, MatchRule } from '../types'
import {
  Collector,
  ImportError,
  cardOf,
  dateOf,
  fieldOf,
  fieldsOf,
  fromCsv,
  identityOf,
  joined,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  passkeyOf,
  recordOf,
  recordsOf,
  skippedOnly,
  sshOf,
  stringOf,
  valuesOf,
} from './build'
import type { Imported } from './types'

const NAME = 'Bitwarden'
const ENCRYPTED = 'The export is encrypted: export it again from Bitwarden as "JSON" or "CSV", not "JSON (Encrypted)".'
const MATCH: Record<number, MatchRule> = {
  0: 'domain',
  1: 'host',
  2: 'prefix',
  3: 'exact',
  4: 'domain',
  5: 'never',
}
const FIELD_KINDS: Record<number, FieldKind> = { 0: 'text', 1: 'hidden', 2: 'text' }
const LINKED = 3
const IDENTITY: Record<string, IdentityKey> = {
  firstName: 'firstName',
  middleName: 'middleName',
  lastName: 'lastName',
  email: 'email',
  phone: 'phone',
  city: 'city',
  state: 'state',
  postalCode: 'zip',
  country: 'country',
  company: 'company',
  ssn: 'ssn',
  passportNumber: 'passport',
  licenseNumber: 'license',
}
export function parseBitwarden(text: string): Imported {
  return text.trimStart().startsWith('{') ? parseBitwardenJson(text) : parseBitwardenCsv(text)
}
function customFieldsOf(raw: unknown): Field[] {
  return recordsOf(raw)
    .filter(({ type, name, value }) => type !== LINKED && [name, value].some(Boolean))
    .map(({ type, name, value }) => fieldOf(name, value, FIELD_KINDS[Number(type)]))
}
function contentOf(item: Fields, into: Collector): Content {
  const shared = { title: item.name, note: item.notes, fields: customFieldsOf(item.fields) }
  const type = Number(item.type)
  switch (type) {
    case 1: {
      const { username, password, totp, uris, fido2Credentials } = recordOf(item.login)
      const urls = recordsOf(uris).map((one) => ({ url: one.uri, match: MATCH[Number(one.match ?? 0)] }))
      const passkeys = recordsOf(fido2Credentials).map((key) => passkeyOf(key, key.keyValue, key.creationDate))
      return loginOf({ ...shared, username, password, totp, urls, passkeys })
    }
    case 3: {
      const { cardholderName: holder, number, expYear, expMonth, code } = recordOf(item.card)
      return cardOf({ ...shared, holder, number, code, expiry: yearMonthOf(stringOf(expYear), stringOf(expMonth)) })
    }
    case 4: {
      const id = recordOf(item.identity)
      const street = joined([id.address1, id.address2, id.address3], '\n')
      const extra = [
        { name: 'Title', value: id.title, kind: 'text' },
        { name: 'Username', value: id.username, kind: 'text' },
      ]
      return identityOf({ ...shared, values: { ...valuesOf(id, IDENTITY), street }, extra })
    }
    case 5: {
      const { privateKey, publicKey, keyFingerprint: value } = recordOf(item.sshKey)
      const fields = [...shared.fields, ...fieldsOf([{ name: 'Fingerprint', value, kind: 'text' }])]
      return sshOf({ ...shared, fields, privateKey, publicKey })
    }
    default:
      if (type !== 2)
        into.skip(`Kept as a note: Orden has no kind for Bitwarden's type ${stringOf(item.type)}.`, item.name)
      return noteOf(shared.title, shared.note, shared.fields)
  }
}
const namesOf = (raw: unknown): Map<unknown, unknown> => new Map(recordsOf(raw).map((one) => [one.id, one.name]))
export const isItem = (item: Fields): boolean => stringOf(item.type) !== ''
function parseBitwardenJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (root.encrypted === true) return skippedOnly(NAME, ENCRYPTED)
  const items = recordsOf(root.items)
  if (!Array.isArray(root.items) || (items.length > 0 && !items.some(isItem))) {
    throw new ImportError('This is not a Bitwarden export.')
  }
  const folders = namesOf(root.folders)
  const collections = namesOf(root.collections)
  const into = new Collector(NAME)
  into.each(
    items,
    (item) => item.name,
    (item) => {
      const collection = listOf(item.collectionIds).find((id) => collections.has(id))
      return {
        content: isItem(item) ? contentOf(item, into) : refused(),
        vault: collections.get(collection),
        created: item.creationDate,
        modified: item.revisionDate,
        pinned: item.favorite === true,
        trashed: dateOf(item.deletedDate) !== null,
        folder: folders.get(item.folderId),
      }
    },
  )
  return into.result()
}
function csvFieldsOf(text: string): Field[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  return lines.map((line) => {
    const at = line.indexOf(': ')
    return at < 0 ? fieldOf('', line, undefined) : fieldOf(line.slice(0, at), line.slice(at + 2), undefined)
  })
}
function parseBitwardenCsv(text: string): Imported {
  return fromCsv('bitwarden', text, NAME, ({ cell }, into) => {
    const [type, title, note, fields] = [cell('type'), cell('name'), cell('notes'), csvFieldsOf(cell('fields'))]
    const person = { username: cell('login_username'), password: cell('login_password'), totp: cell('login_totp') }
    const urls = cell('login_uri').split(/,|\r?\n/)
    const content = type === 'note' ? noteOf(title, note, fields) : loginOf({ title, note, fields, ...person, urls })
    if (!['', 'login', 'note'].includes(type)) {
      into.skip(`Kept as a login: Bitwarden's CSV has no type "${type}".`, content.title)
    }
    const [vault] = cell('collections').split(',')
    return { content, vault, pinned: cell('favorite') === '1', folder: cell('folder') }
  })
}
