import { jsonIn, string, type Fields } from '../shape'
import type { Content, Field, FieldKind, IdentityKey, Section } from '../types'
import {
  Collector,
  ImportError,
  cardOf,
  customOf,
  dayOf,
  fieldOf,
  folderPaths,
  fromCsv,
  identityOf,
  joined,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  recordOf,
  recordsOf,
  sectionOf,
  sshOf,
  stringOf,
  textOf,
  urlsIn,
  wifiOf,
  type Files,
  type Found,
  type IdentityValues,
} from './build'
import type { Imported } from './types'

const NAME = '1Password'
const SEPARATOR = /^\*\*\*[0-9a-f-]{36}\*\*\*$/i
type Category = 'login' | 'card' | 'note' | 'identity' | 'wifi' | 'ssh' | 'custom' | 'unknown'
interface OneField {
  id: string
  title: string
  section: string
  kind: FieldKind | undefined
  value: string
  places?: IdentityValues
  ssh?: Fields
}
interface OneItem {
  category: Category
  template: string
  title: unknown
  note: unknown
  urls: string[]
  login: Map<string, unknown>
  password: unknown
  fields: OneField[]
}
const CATEGORIES: Record<string, Category> = {
  '001': 'login',
  '002': 'card',
  '003': 'note',
  '004': 'identity',
  '005': 'login',
  '006': 'note',
  '109': 'wifi',
  '114': 'ssh',
}
const TEMPLATES: Record<string, string> = {
  '100': 'Software License',
  '101': 'Bank Account',
  '102': 'Database',
  '103': 'Driver License',
  '104': 'Outdoor License',
  '105': 'Membership',
  '106': 'Passport',
  '107': 'Reward Program',
  '108': 'Social Security Number',
  '110': 'Server',
  '111': 'Email Account',
  '112': 'API Credential',
  '113': 'Medical Record',
  '115': 'Crypto Wallet',
}
const LEGACY: Record<string, Category> = {
  'webforms.WebForm': 'login',
  'wallet.financial.CreditCard': 'card',
  'securenotes.SecureNote': 'note',
  'identities.Identity': 'identity',
  'passwords.Password': 'login',
  'wallet.computer.Router': 'wifi',
}
const IDENTITY: Record<string, IdentityKey> = {
  firstname: 'firstName',
  initial: 'middleName',
  lastname: 'lastName',
  sex: 'gender',
  gender: 'gender',
  birthdate: 'birthdate',
  occupation: 'jobTitle',
  jobtitle: 'jobTitle',
  company: 'company',
  defphone: 'phone',
  cellphone: 'secondPhone',
  busphone: 'workPhone',
  email: 'email',
  website: 'website',
  yahoo: 'yahoo',
}
const SHOWN = new Set(['string', 'email', 'url', 'phone', 'menu', 'gender', 'creditcardtype', 'cctype'])
const CARD: Record<string, FieldKind> = {
  cardholder: 'text',
  ccnum: 'hidden',
  cvv: 'hidden',
  pin: 'hidden',
  expiry: 'text',
}
const ADDRESS = ['street', 'city', 'state', 'zip', 'country'] as const
export function parseOnePassword(data: string | Files): Imported {
  if (typeof data !== 'string') return parse1pux(data)
  if (Array.isArray(recordOf(jsonIn(data)).accounts)) return parseAccounts(data)
  return /^\s*(\{|\*\*\*)/.test(data) ? parse1pif(data) : parseOnePasswordCsv(data)
}
function parse1pux(files: Files): Imported {
  const name = Object.keys(files).find((one) => one === 'export.data' || one.endsWith('/export.data'))
  const bytes = files[name ?? '']
  if (bytes === undefined) throw new ImportError('The 1PUX archive has no export.data.')
  return parseAccounts(textOf(bytes))
}
function monthYearText(value: unknown): string {
  const digits = stringOf(value)
  return /^\d{6}$/.test(digits) ? `${digits.slice(0, 4)}-${digits.slice(4)}` : digits
}
function typedField(type: string, place: Pick<OneField, 'id' | 'title' | 'section'>, value: unknown): OneField | null {
  const raw = recordOf(value)
  const as = (kind: OneField['kind'], text: string): OneField => ({ ...place, kind, value: text })
  switch (type) {
    case 'file':
    case 'reference':
      return null
    case 'totp':
      return as('totp', stringOf(value))
    case 'concealed':
      return as('hidden', stringOf(value))
    case 'date':
      return as('date', dayOf(value))
    case 'monthYear':
      return as('text', monthYearText(value))
    case 'address': {
      const places = Object.fromEntries(ADDRESS.map((key) => [key, raw[key]]))
      return { ...as('text', joined(Object.values(places), ', ')), places }
    }
    case 'sshKey': {
      const { privateKey, publicKey } = recordOf(raw.metadata)
      return { ...as('hidden', ''), ssh: { privateKey: stringOf(raw.privateKey) || privateKey, publicKey } }
    }
    default:
      return as(SHOWN.has(type.toLowerCase()) ? 'text' : undefined, stringOf(value) || stringOf(raw.email_address))
  }
}
const designated = (fields: unknown): Map<string, unknown> =>
  new Map(recordsOf(fields).map((field) => [stringOf(field.designation), field.value]))
function fieldsIn(sections: unknown, read: (field: Fields, section: string) => OneField | null): OneField[] {
  return recordsOf(sections)
    .flatMap((section) => recordsOf(section.fields).map((field) => read(field, stringOf(section.title))))
    .filter((field) => field !== null)
}
function urlsOf(urls: unknown, only: unknown): string[] {
  const listed = recordsOf(urls).map((one) => stringOf(one.url))
  return listed.length > 0 ? listed : [stringOf(only)]
}
function parseAccounts(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (!Array.isArray(root.accounts)) throw new ImportError('This is not a 1Password export.')
  const into = new Collector(NAME)
  for (const vault of recordsOf(root.accounts).flatMap((account) => recordsOf(account.vaults))) {
    into.each(
      recordsOf(vault.items),
      (item) => recordOf(item.overview).title,
      (item) => ({ ...foundIn(item, into), vault: recordOf(vault.attrs).name }),
    )
  }
  return into.result()
}
function foundIn(raw: Fields, into: Collector): Found {
  const uuid = stringOf(raw.categoryUuid)
  const overview = recordOf(raw.overview)
  const details = recordOf(raw.details)
  let attachment = recordOf(details.documentAttributes).fileName !== undefined
  const fields = fieldsIn(details.sections, (field, section) => {
    const [type, value] = Object.entries(recordOf(field.value))[0] ?? ['reference', undefined]
    if (type === 'file') attachment = true
    return typedField(type, { id: stringOf(field.id), title: stringOf(field.title), section }, value)
  })
  const item: OneItem = {
    category: CATEGORIES[uuid] ?? (TEMPLATES[uuid] ? 'custom' : 'unknown'),
    template: TEMPLATES[uuid] ?? uuid,
    title: overview.title,
    note: details.notesPlain,
    urls: urlsOf(overview.urls, overview.url),
    login: designated(details.loginFields),
    password: details.password,
    fields,
  }
  const content = contentOf(item, into)
  if (attachment) into.skip('Its file was not imported.', item.title)
  if (Object.keys(recordOf(details.passkey)).length > 0) {
    into.skip('Its passkey stays in 1Password: 1Password does not export it.', item.title)
  }
  return {
    content,
    created: raw.createdAt,
    modified: raw.updatedAt,
    trashed: ['archived', 'trashed'].includes(stringOf(raw.state)),
    pinned: Number(raw.favIndex ?? 0) > 0,
    folder: listOf(overview.tags)[0],
  }
}
function parse1pif(text: string): Imported {
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  const records = lines.filter((line) => line !== '' && !SEPARATOR.test(line)).map((line) => recordOf(jsonIn(line)))
  if (!records.some((one) => 'typeName' in one)) throw new ImportError('This is not a 1Password 1PIF export.')
  const folders = records.filter((one) => one.typeName === 'system.folder.Regular')
  const paths = folderPaths(folders, 'uuid', 'title', 'folderUuid')
  const into = new Collector(NAME)
  into.each(
    records.filter((one) => !stringOf(one.typeName).startsWith('system.')),
    (record) => record.title,
    (record) => ({
      content: contentOf(legacyItem(record), into),
      created: record.createdAt,
      modified: record.updatedAt,
      trashed: record.trashed === true,
      pinned: record.faveIndex !== undefined,
      folder: paths.get(stringOf(record.folderUuid)) ?? listOf(recordOf(record.openContents).tags)[0],
    }),
  )
  return into.result()
}
function legacyItem(raw: Fields): OneItem {
  const typeName = string(raw.typeName)
  const isWallet = typeName.startsWith('wallet.')
  const secure = recordOf(raw.secureContents)
  const { expiry_mm: month, expiry_yy: year } = secure
  const card = { ...secure, expiry: month && year ? `${stringOf(month)}/${stringOf(year)}` : '' }
  const cardFields = Object.entries(card)
    .filter(([key]) => Object.hasOwn(CARD, key))
    .map(([key, value]): OneField => ({ id: key, title: key, section: '', kind: CARD[key], value: stringOf(value) }))
  const sections = [...listOf(secure.sections), ...listOf(recordOf(secure.unknown_details).sections)]
  const fields = fieldsIn(sections, (field, section) => {
    const id = stringOf(field.n)
    const type = id.startsWith('TOTP') ? 'totp' : stringOf(field.k)
    return typedField(type, { id, title: stringOf(field.t), section }, field.v)
  })
  return {
    category: LEGACY[typeName] ?? (isWallet ? 'custom' : 'unknown'),
    template: isWallet ? typeName.replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2') : typeName,
    title: raw.title,
    note: secure.notesPlain,
    urls: urlsOf(secure.URLs, raw.location),
    login: designated(secure.fields),
    password: secure.password,
    fields: [...cardFields, ...fields],
  }
}
function extraOf(fields: readonly OneField[]): Field[] {
  return fields.map((one) => fieldOf(one.title || one.id, one.value, one.kind))
}
function sectionsOf(fields: readonly OneField[]): Section[] {
  const names = [...new Set(fields.map((one) => one.section))]
  return names.map((name) => sectionOf(name, extraOf(fields.filter((one) => one.section === name))))
}
function placesOf(field: OneField): IdentityValues {
  const key = IDENTITY[field.id]
  return field.places ?? (key ? { [key]: field.value } : {})
}
function contentOf(item: OneItem, into: Collector): Content {
  const shared = { title: item.title, note: item.note }
  const fields = item.fields.filter((one) => one.value !== '')
  const take = (is: (field: OneField) => boolean): string | undefined => {
    const at = fields.findIndex(is)
    return at < 0 ? undefined : fields.splice(at, 1)[0]?.value
  }
  const takeId = (id: string): string | undefined => take((one) => one.id === id)
  switch (item.category) {
    case 'login': {
      const username = item.login.get('username')
      const password = item.login.get('password') ?? item.password
      const totp = take((one) => one.kind === 'totp')
      return loginOf({ ...shared, username, password, totp, urls: item.urls, fields: extraOf(fields) })
    }
    case 'card': {
      const card = { holder: takeId('cardholder'), number: takeId('ccnum'), code: takeId('cvv') }
      const more = { expiry: takeId('expiry'), pin: takeId('pin') }
      return cardOf({ ...shared, ...card, ...more, fields: extraOf(fields.filter((one) => one.id !== 'type')) })
    }
    case 'identity': {
      const extra = fields.map((one) => ({ ...one, name: one.title || one.id, places: placesOf(one) }))
      return identityOf({ ...shared, extra })
    }
    case 'wifi': {
      const [ssid, password] = [takeId('network_name'), takeId('wireless_password')]
      const security = takeId('wireless_security')
      return wifiOf({ ...shared, ssid, password, security, sections: sectionsOf(fields) })
    }
    case 'ssh': {
      const pair = item.fields.find((one) => one.ssh?.privateKey)?.ssh
      return sshOf({ ...shared, ...pair, sections: sectionsOf(fields) })
    }
    case 'custom':
      return customOf({ ...shared, template: item.template, sections: sectionsOf(fields) })
    case 'unknown':
      into.skip(`Kept as a note: Orden has no kind for 1Password's "${item.template}".`, item.title)
      return noteOf(item.title, item.note, extraOf(fields))
    case 'note':
      return noteOf(item.title, item.note, extraOf(fields))
  }
}
const CSV_KNOWN = new Set(
  `title,name,url,urls,website,login_url,username,login_username,password,login_password,otpauth,
one-time password,favorite,archived,tags,notes,notesplain,type`.split(/,\n?/),
)
function parseOnePasswordCsv(text: string): Imported {
  const flag = (value: string): boolean => ['true', '1', 'yes'].includes(value.toLowerCase())
  return fromCsv('onepassword', text, NAME, ({ cell, others }) => {
    const content = loginOf({
      title: cell('title', 'name'),
      note: cell('notes', 'notesPlain'),
      username: cell('username', 'login_username'),
      password: cell('password', 'login_password'),
      totp: cell('otpauth', 'one-time password'),
      urls: urlsIn(cell('url', 'urls', 'website', 'login_url')),
      fields: others(CSV_KNOWN).map(([key, value]) => fieldOf(key, value, undefined)),
    })
    const [folder] = cell('tags').split(/[,;]/)
    return { content, pinned: flag(cell('favorite')), trashed: flag(cell('archived')), folder }
  })
}
