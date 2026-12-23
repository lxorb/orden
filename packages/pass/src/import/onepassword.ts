import { jsonIn, type Fields } from '../shape'
import type { Content, Field, FieldKind, IdentityKey, Section } from '../types'
import {
  Collector,
  ImportError,
  type IdentityValues,
  cardOf,
  customOf,
  dateOf,
  dayOf,
  fieldOf,
  folderPaths,
  identityOf,
  itemOf,
  jsonOf,
  listOf,
  loginOf,
  noteOf,
  pick,
  recordOf,
  sectionOf,
  sshOf,
  stringOf,
  textOf,
  urlsIn,
  wifiOf,
  type Files,
} from './build'
import { csvRecords } from './csv'
import type { Imported, ImportedItem } from './types'

const NAME = '1Password'
const SEPARATOR = /^\*\*\*[0-9a-f-]{36}\*\*\*$/i
type Category = 'login' | 'card' | 'note' | 'identity' | 'password' | 'document' | 'wifi' | 'ssh' | 'custom' | 'unknown'
interface OneField {
  id: string
  title: string
  section: string
  kind: FieldKind
  value: string
  address?: IdentityValues
  ssh?: { privateKey: string; publicKey: string }
}
interface OneItem extends Omit<ImportedItem, 'content'> {
  category: Category
  template: string
  title: string
  note: string
  urls: string[]
  username: string
  password: string
  fields: OneField[]
  attachment: boolean
  passkey: boolean
}
const CATEGORIES: Record<string, [Category, string]> = {
  '001': ['login', 'Login'],
  '002': ['card', 'Credit Card'],
  '003': ['note', 'Secure Note'],
  '004': ['identity', 'Identity'],
  '005': ['password', 'Password'],
  '006': ['document', 'Document'],
  '100': ['custom', 'Software License'],
  '101': ['custom', 'Bank Account'],
  '102': ['custom', 'Database'],
  '103': ['custom', 'Driver License'],
  '104': ['custom', 'Outdoor License'],
  '105': ['custom', 'Membership'],
  '106': ['custom', 'Passport'],
  '107': ['custom', 'Reward Program'],
  '108': ['custom', 'Social Security Number'],
  '109': ['wifi', 'Wireless Router'],
  '110': ['custom', 'Server'],
  '111': ['custom', 'Email Account'],
  '112': ['custom', 'API Credential'],
  '113': ['custom', 'Medical Record'],
  '114': ['ssh', 'SSH Key'],
  '115': ['custom', 'Crypto Wallet'],
}
const LEGACY: Record<string, [Category, string]> = {
  'webforms.WebForm': ['login', 'Login'],
  'wallet.financial.CreditCard': ['card', 'Credit Card'],
  'securenotes.SecureNote': ['note', 'Secure Note'],
  'identities.Identity': ['identity', 'Identity'],
  'passwords.Password': ['password', 'Password'],
  'wallet.computer.Router': ['wifi', 'Wireless Router'],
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
function addressOf(value: unknown): IdentityValues {
  const raw = recordOf(value)
  return Object.fromEntries(ADDRESS.map((key) => [key, stringOf(raw[key])]).filter(([, text]) => text !== ''))
}
function typedField(
  type: string,
  field: { id: string; title: string; section: string },
  value: unknown,
): OneField | null {
  switch (type) {
    case 'file':
    case 'reference':
      return null
    case 'totp':
      return { ...field, kind: 'totp', value: stringOf(value) }
    case 'concealed':
      return { ...field, kind: 'hidden', value: stringOf(value) }
    case 'date':
      return { ...field, kind: 'date', value: dayOf(value) }
    case 'monthYear':
      return { ...field, kind: 'text', value: monthYearText(value) }
    case 'email':
      return { ...field, kind: 'text', value: stringOf(value) || stringOf(recordOf(value).email_address) }
    case 'address': {
      const address = addressOf(value)
      return { ...field, kind: 'text', value: Object.values(address).join(', '), address }
    }
    case 'sshKey': {
      const key = recordOf(value)
      const { privateKey, publicKey } = recordOf(key.metadata)
      const ssh = { privateKey: stringOf(key.privateKey) || stringOf(privateKey), publicKey: stringOf(publicKey) }
      return { ...field, kind: 'hidden', value: '', ssh }
    }
    default:
      return { ...field, kind: 'text', value: stringOf(value) }
  }
}
function designated(fields: unknown): Map<string, string> {
  return new Map(
    listOf(fields)
      .map(recordOf)
      .map((field) => [stringOf(field.designation), stringOf(field.value)]),
  )
}
function fieldsIn(sections: readonly unknown[], read: (field: Fields, section: string) => OneField | null): OneField[] {
  return sections
    .map(recordOf)
    .flatMap((section) => listOf(section.fields).map((field) => read(recordOf(field), stringOf(section.title))))
    .filter((field) => field !== null)
}
function urlsOf(urls: unknown, only: unknown): string[] {
  const listed = listOf(urls).map((one) => stringOf(recordOf(one).url))
  return listed.length > 0 ? listed : [stringOf(only)]
}
function parseAccounts(text: string): Imported {
  const root = recordOf(jsonOf(text))
  if (!Array.isArray(root.accounts)) throw new ImportError('This is not a 1Password export.')
  const into = new Collector(NAME)
  for (const vault of root.accounts.flatMap((account) => listOf(recordOf(account).vaults)).map(recordOf)) {
    for (const item of listOf(vault.items)) add(into, puxItem(recordOf(item)), stringOf(recordOf(vault.attrs).name))
  }
  return into.result()
}
function puxItem(raw: Fields): OneItem {
  const uuid = stringOf(raw.categoryUuid)
  const [category, template] = CATEGORIES[uuid] ?? ['unknown', uuid]
  const overview = recordOf(raw.overview)
  const details = recordOf(raw.details)
  const login = designated(details.loginFields)
  let attachment = recordOf(details.documentAttributes).fileName !== undefined
  const fields = fieldsIn(listOf(details.sections), (field, section) => {
    const [type, value] = Object.entries(recordOf(field.value))[0] ?? ['reference', undefined]
    if (type === 'file') attachment = true
    return typedField(type, { id: stringOf(field.id), title: stringOf(field.title), section }, value)
  })
  return {
    category,
    template,
    title: stringOf(overview.title),
    note: stringOf(details.notesPlain),
    urls: urlsOf(overview.urls, overview.url),
    username: login.get('username') ?? '',
    password: login.get('password') ?? stringOf(details.password),
    fields,
    created: dateOf(raw.createdAt),
    modified: dateOf(raw.updatedAt),
    trashed: ['archived', 'trashed'].includes(stringOf(raw.state)),
    pinned: Number(raw.favIndex ?? 0) > 0,
    folder: stringOf(listOf(overview.tags)[0]),
    attachment,
    passkey: Object.keys(recordOf(details.passkey)).length > 0,
  }
}
function legacyCategory(typeName: string): [Category, string] {
  const known = LEGACY[typeName]
  if (known) return known
  if (!typeName.startsWith('wallet.')) return ['unknown', typeName]
  return ['custom', typeName.replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2')]
}
function parse1pif(text: string): Imported {
  const records = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !SEPARATOR.test(line))
    .map((line) => recordOf(jsonOf(line)))
  if (records.length === 0) throw new ImportError('This is not a 1Password 1PIF export.')
  const folders = folderPaths(
    records
      .filter((one) => one.typeName === 'system.folder.Regular')
      .map((one) => ({ id: stringOf(one.uuid), name: stringOf(one.title), parent: stringOf(one.folderUuid) })),
  )
  const into = new Collector(NAME)
  for (const record of records) {
    if (!stringOf(record.typeName).startsWith('system.')) add(into, legacyItem(record, folders))
  }
  return into.result()
}
function legacyItem(raw: Fields, folders: Map<string, string>): OneItem {
  const [category, template] = legacyCategory(stringOf(raw.typeName))
  const secure = recordOf(raw.secureContents)
  const login = designated(secure.fields)
  const month = stringOf(secure.expiry_mm)
  const year = stringOf(secure.expiry_yy)
  const card = { ...secure, expiry: month !== '' && year !== '' ? `${month}/${year}` : '' }
  const cardFields = Object.entries(card)
    .filter(([key, value]) => ['cardholder', 'ccnum', 'cvv', 'pin', 'expiry'].includes(key) && stringOf(value) !== '')
    .map(([key, value]): OneField => ({ id: key, title: key, section: '', kind: 'text', value: stringOf(value) }))
  const sections = [...listOf(secure.sections), ...listOf(recordOf(secure.unknown_details).sections)]
  const fields = fieldsIn(sections, (field, section) => {
    const id = stringOf(field.n)
    return typedField(
      id.startsWith('TOTP') ? 'totp' : stringOf(field.k),
      { id, title: stringOf(field.t), section },
      field.v,
    )
  })
  return {
    category,
    template,
    title: stringOf(raw.title),
    note: stringOf(secure.notesPlain),
    urls: urlsOf(secure.URLs, raw.location),
    username: login.get('username') ?? '',
    password: login.get('password') ?? stringOf(secure.password),
    fields: [...cardFields, ...fields],
    created: dateOf(raw.createdAt),
    modified: dateOf(raw.updatedAt),
    trashed: raw.trashed === true,
    pinned: raw.faveIndex !== undefined,
    folder: folders.get(stringOf(raw.folderUuid)) ?? stringOf(listOf(recordOf(raw.openContents).tags)[0]),
    attachment: false,
    passkey: false,
  }
}
function extraOf(fields: readonly OneField[]): Field[] {
  return fields.map((one) => fieldOf(one.title || one.id, one.value, one.kind))
}
function sectionsOf(fields: readonly OneField[]): Section[] {
  const names = [...new Set(fields.map((one) => one.section))]
  return names.map((name) => sectionOf(name, extraOf(fields.filter((one) => one.section === name))))
}
function identityContent(shared: { title: string; note: string }, fields: readonly OneField[]): Content {
  const values: IdentityValues = {}
  const rest: OneField[] = []
  for (const field of fields) {
    const key = IDENTITY[field.id]
    if (field.address) Object.assign(values, { ...field.address, ...values })
    else if (key !== undefined && values[key] === undefined) values[key] = field.value
    else rest.push(field)
  }
  return identityOf({
    ...shared,
    values,
    extra: rest.map((one) => ({ name: one.title || one.id, value: one.value, kind: one.kind })),
  })
}
function contentOf(item: OneItem): Content {
  const shared = { title: item.title, note: item.note }
  const fields = item.fields.filter((one) => one.value !== '')
  const take = (wanted: (field: OneField) => boolean): string => {
    const at = fields.findIndex(wanted)
    return at < 0 ? '' : (fields.splice(at, 1)[0]?.value ?? '')
  }
  const takeId = (id: string): string => take((one) => one.id === id)
  switch (item.category) {
    case 'login':
    case 'password':
      return loginOf({
        ...shared,
        username: item.username,
        password: item.password,
        totp: take((one) => one.kind === 'totp'),
        urls: item.urls,
        fields: extraOf(fields),
      })
    case 'card':
      return cardOf({
        ...shared,
        holder: takeId('cardholder'),
        number: takeId('ccnum'),
        code: takeId('cvv'),
        expiry: takeId('expiry'),
        pin: takeId('pin'),
        fields: extraOf(fields.filter((one) => one.id !== 'type')),
      })
    case 'identity':
      return identityContent(shared, fields)
    case 'wifi':
      return wifiOf({
        ...shared,
        ssid: takeId('network_name'),
        password: takeId('wireless_password'),
        security: takeId('wireless_security'),
        sections: sectionsOf(fields),
      })
    case 'ssh':
      return sshOf({
        ...shared,
        ...item.fields.find((one) => one.ssh?.privateKey)?.ssh,
        sections: sectionsOf(fields),
      })
    case 'custom':
      return customOf({ ...shared, template: item.template, sections: sectionsOf(fields) })
    case 'note':
    case 'document':
    case 'unknown':
      return noteOf(item.title, item.note, extraOf(fields))
  }
}
function add(into: Collector, item: OneItem, vault?: string): void {
  if (item.category === 'unknown') {
    into.skip(`Kept as a note: Orden has no kind for 1Password's "${item.template}".`, item.title)
  }
  if (item.attachment) into.skip('Its file was not imported.', item.title)
  if (item.passkey) into.skip('Its passkey stays in 1Password: 1Password does not export it.', item.title)
  into.add(itemOf(contentOf(item), item), vault)
}
const CSV_KNOWN = new Set(
  `title,name,url,urls,website,login_url,username,login_username,password,login_password,otpauth,
one-time password,favorite,archived,tags,notes,notesplain,type`.split(/,\n?/),
)
function parseOnePasswordCsv(text: string): Imported {
  const rows = csvRecords(text)
  const first = rows[0]
  if (first && !Object.keys(first).some((key) => key.toLowerCase() === 'password')) {
    throw new ImportError('This is not a 1Password CSV export.')
  }
  const into = new Collector(NAME)
  const flag = (value: string): boolean => ['true', '1', 'yes'].includes(value.toLowerCase())
  for (const row of rows) {
    const content = loginOf({
      title: pick(row, 'title', 'name'),
      note: pick(row, 'notes', 'notesPlain'),
      username: pick(row, 'username', 'login_username'),
      password: pick(row, 'password', 'login_password'),
      totp: pick(row, 'otpauth', 'one-time password'),
      urls: urlsIn(pick(row, 'url', 'urls', 'website', 'login_url')),
      fields: Object.entries(row)
        .filter(([key, value]) => !CSV_KNOWN.has(key.toLowerCase()) && value !== '')
        .map(([key, value]) => fieldOf(key, value)),
    })
    into.add(
      itemOf(content, {
        pinned: flag(pick(row, 'favorite')),
        trashed: flag(pick(row, 'archived')),
        folder: pick(row, 'tags').split(/[,;]/)[0] ?? null,
      }),
    )
  }
  return into.result()
}
