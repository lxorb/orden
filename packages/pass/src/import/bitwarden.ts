import { yearMonthOf } from '../card'
import type { Fields } from '../shape'
import type { Content, Field, FieldKind, IdentityKey, MatchRule } from '../types'
import {
  Collector,
  ImportError,
  cardOf,
  dateOf,
  fieldOf,
  fieldsOf,
  identityOf,
  itemOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  passkeyOf,
  recordOf,
  skippedOnly,
  sshOf,
  stringOf,
  valuesOf,
} from './build'
import { csvRecords, type CsvRecord } from './csv'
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
  return listOf(raw)
    .map(recordOf)
    .flatMap((field) => {
      const kind = FIELD_KINDS[Number(field.type ?? 0)]
      return kind === undefined ? [] : [fieldOf(stringOf(field.name), stringOf(field.value), kind)]
    })
    .filter((field) => field.name !== '' || field.value !== '')
}
function contentOf(item: Fields): Content {
  const title = stringOf(item.name)
  const note = stringOf(item.notes)
  const fields = customFieldsOf(item.fields)
  switch (Number(item.type)) {
    case 1: {
      const login = recordOf(item.login)
      const uris = listOf(login.uris).map(recordOf)
      const passkeys = listOf(login.fido2Credentials).map(recordOf)
      return loginOf({
        title,
        note,
        fields,
        username: stringOf(login.username),
        password: stringOf(login.password),
        totp: stringOf(login.totp),
        urls: uris.map((one) => ({ url: stringOf(one.uri), match: MATCH[Number(one.match ?? 0)] })),
        passkeys: passkeys.map((key) => passkeyOf(key, stringOf(key.keyValue), key.creationDate)),
      })
    }
    case 3: {
      const card = recordOf(item.card)
      return cardOf({
        title,
        note,
        fields,
        holder: stringOf(card.cardholderName),
        number: stringOf(card.number),
        expiry: yearMonthOf(stringOf(card.expYear), stringOf(card.expMonth)),
        code: stringOf(card.code),
      })
    }
    case 4: {
      const id = recordOf(item.identity)
      const street = ['address1', 'address2', 'address3']
        .map((key) => stringOf(id[key]).trim())
        .filter((line) => line !== '')
        .join('\n')
      return identityOf({
        title,
        note,
        fields,
        values: { ...valuesOf(id, IDENTITY), street },
        extra: [
          { name: 'Title', value: stringOf(id.title) },
          { name: 'Username', value: stringOf(id.username) },
        ],
      })
    }
    case 5: {
      const ssh = recordOf(item.sshKey)
      return sshOf({
        title,
        note,
        fields: [...fields, ...fieldsOf([{ name: 'Fingerprint', value: stringOf(ssh.keyFingerprint) }])],
        privateKey: stringOf(ssh.privateKey),
        publicKey: stringOf(ssh.publicKey),
      })
    }
    default:
      return noteOf(title, note, fields)
  }
}
function namesOf(raw: unknown): Map<string, string> {
  return new Map(
    listOf(raw)
      .map(recordOf)
      .map((one) => [stringOf(one.id), stringOf(one.name)]),
  )
}
function parseBitwardenJson(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (root.encrypted === true) return skippedOnly(NAME, ENCRYPTED)
  if (!Array.isArray(root.items)) throw new ImportError('This is not a Bitwarden export.')
  const folders = namesOf(root.folders)
  const collections = namesOf(root.collections)
  const into = new Collector(NAME)
  for (const item of root.items.map(recordOf)) {
    const content = contentOf(item)
    if (![1, 2, 3, 4, 5].includes(Number(item.type)))
      into.skip(`Kept as a note: Orden has no kind for Bitwarden's type ${stringOf(item.type)}.`, content.title)
    const collection = listOf(item.collectionIds)
      .map((id) => collections.get(stringOf(id)))
      .find((name) => name !== undefined)
    into.add(
      itemOf(content, {
        created: dateOf(item.creationDate),
        modified: dateOf(item.revisionDate),
        pinned: item.favorite === true,
        trashed: dateOf(item.deletedDate) !== null,
        folder: folders.get(stringOf(item.folderId)) ?? null,
      }),
      collection,
    )
  }
  return into.result()
}
function csvFieldsOf(text: string): Field[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const at = line.indexOf(': ')
      return at < 0 ? fieldOf('', line) : fieldOf(line.slice(0, at), line.slice(at + 2))
    })
}
function csvContentOf(row: CsvRecord): Content {
  const title = row.name ?? ''
  const note = row.notes ?? ''
  const fields = csvFieldsOf(row.fields ?? '')
  if (row.type === 'note') return noteOf(title, note, fields)
  return loginOf({
    title,
    note,
    fields,
    username: row.login_username ?? '',
    password: row.login_password ?? '',
    totp: row.login_totp ?? '',
    urls: (row.login_uri ?? '').split(/,|\r?\n/),
  })
}
function parseBitwardenCsv(text: string): Imported {
  const rows = csvRecords(text)
  const first = rows[0]
  if (first && !('login_password' in first)) throw new ImportError('This is not a Bitwarden CSV export.')
  const into = new Collector(NAME)
  for (const row of rows) {
    const type = row.type ?? ''
    const content = csvContentOf(row)
    if (!['', 'login', 'note'].includes(type)) {
      into.skip(`Kept as a login: Bitwarden's CSV has no type "${type}".`, content.title)
    }
    const collection = row.collections?.split(',')[0]
    into.add(itemOf(content, { pinned: row.favorite === '1', folder: row.folder ?? null }), collection)
  }
  return into.result()
}
