import { shortExpiry } from '@orden/pass/card'
import { totpIn } from '@orden/pass/totp'
import {
  IDENTITY_FIELDS,
  type Content,
  type Field,
  type FieldKind,
  type IdentityGroup,
  type IdentityKey,
  type Section,
} from '@orden/pass/types'
import { newId } from './rows'
import { fieldKindLabel, identityFieldName, identityGroupName } from './words'

export const IDENTITY_FIRST: Record<IdentityGroup, readonly IdentityKey[]> = {
  personal: ['fullName', 'email', 'phone'],
  address: ['organization', 'street', 'zip', 'city', 'state', 'country'],
  contact: ['ssn', 'passport', 'license', 'website', 'x', 'secondPhone'],
  work: ['company', 'jobTitle'],
}
export const HIDDEN_IDENTITY: ReadonlySet<IdentityKey> = new Set(['ssn', 'passport', 'license'])
export function newField(kind: FieldKind, name = fieldKindLabel(kind)): Field {
  return { id: newId(), name, kind, value: '' }
}
export function newSection(name: string, fields: Field[] = []): Section {
  return { id: newId(), name, fields }
}
export function fieldShape(kind: FieldKind): 'text' | 'hidden' | 'date' {
  return kind === 'totp' ? 'hidden' : kind
}
export function totpWrong(text: string): string | null {
  return text.trim() !== '' && totpIn(text) === null ? 'This is not a 2FA secret or setup address.' : null
}
interface ShownField {
  id: string
  label: string
  value: string
  kind: FieldKind
  mono?: boolean
  strength?: boolean
  multiline?: boolean
}
export interface ShownGroup {
  id: string
  name: string
  fields: ShownField[]
}
function present(fields: ShownField[]): ShownField[] {
  return fields.filter((one) => one.value.trim() !== '')
}
function extraOf(field: Field): ShownField {
  return {
    id: field.id,
    label: field.name || 'Field',
    value: field.value,
    kind: field.kind,
    ...(field.kind === 'hidden' ? { mono: true } : {}),
  }
}
function mainOf(content: Content): ShownField[] {
  switch (content.kind) {
    case 'login':
      return [
        { id: 'email', label: 'Email', value: content.email, kind: 'text' },
        { id: 'username', label: 'Username', value: content.username, kind: 'text' },
        { id: 'password', label: 'Password', value: content.password, kind: 'hidden', strength: true },
        { id: 'totp', label: '2FA code', value: content.totp, kind: 'totp' },
      ]
    case 'alias':
      return [{ id: 'address', label: 'Alias address', value: content.address, kind: 'text' }]
    case 'card':
      return [
        { id: 'holder', label: 'Name on card', value: content.holder, kind: 'text' },
        { id: 'number', label: 'Card number', value: content.number, kind: 'hidden' },
        { id: 'expiry', label: 'Expiration date', value: shortExpiry(content.expiry), kind: 'text' },
        { id: 'code', label: 'Security code', value: content.code, kind: 'hidden' },
        { id: 'pin', label: 'PIN', value: content.pin, kind: 'hidden' },
      ]
    case 'ssh':
      return [
        { id: 'public', label: 'Public key', value: content.publicKey, kind: 'text', mono: true, multiline: true },
        { id: 'private', label: 'Private key', value: content.privateKey, kind: 'hidden', multiline: true },
      ]
    case 'wifi':
      return [
        { id: 'ssid', label: 'Network name', value: content.ssid, kind: 'text' },
        { id: 'password', label: 'Password', value: content.password, kind: 'hidden' },
      ]
    case 'note':
    case 'identity':
    case 'custom':
      return []
  }
}
function identityGroups(content: Content): ShownGroup[] {
  if (content.kind !== 'identity') return []
  return Object.entries(IDENTITY_FIELDS).map(([group, keys]) => ({
    id: group,
    name: identityGroupName(group as keyof typeof IDENTITY_FIELDS),
    fields: present(
      keys.map((key) => ({
        id: key,
        label: identityFieldName(key),
        value: content.values[key] ?? '',
        kind: HIDDEN_IDENTITY.has(key) ? 'hidden' : 'text',
      })),
    ),
  }))
}
export function groupsOf(content: Content): ShownGroup[] {
  const main: ShownGroup = { id: 'main', name: '', fields: present(mainOf(content)) }
  const sections =
    'sections' in content
      ? content.sections.map(({ id, name, fields }) => ({ id, name, fields: present(fields.map(extraOf)) }))
      : []
  const extra: ShownGroup = { id: 'extra', name: '', fields: present(content.fields.map(extraOf)) }
  return [main, ...identityGroups(content), ...sections, extra].filter((group) => group.fields.length > 0)
}
