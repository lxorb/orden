import { shortExpiry } from './card'
import {
  IDENTITY_FIELDS,
  type Content,
  type Field,
  type FieldKind,
  type Identity,
  type IdentityGroup,
  type IdentityKey,
} from './types'

export const IDENTITY_GROUP_NAMES: Record<IdentityGroup, string> = {
  personal: 'Personal details',
  address: 'Address details',
  contact: 'Contact details',
  work: 'Work details',
}
export const IDENTITY_NAMES: Record<IdentityKey, string> = {
  fullName: 'Full name',
  email: 'Email',
  phone: 'Phone number',
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  birthdate: 'Birthdate',
  gender: 'Gender',
  organization: 'Organization',
  street: 'Street address',
  floor: 'Floor',
  zip: 'ZIP or postal code',
  city: 'City',
  state: 'State or province',
  country: 'Country or region',
  county: 'County',
  ssn: 'Social security number',
  passport: 'Passport number',
  license: 'License number',
  website: 'Website',
  x: 'X handle',
  secondPhone: 'Second phone number',
  linkedin: 'LinkedIn',
  reddit: 'Reddit',
  facebook: 'Facebook',
  yahoo: 'Yahoo',
  instagram: 'Instagram',
  company: 'Company',
  jobTitle: 'Job title',
  personalWebsite: 'Personal website',
  workPhone: 'Work phone number',
  workEmail: 'Work email',
}
export const HIDDEN_IDENTITY: ReadonlySet<IdentityKey> = new Set(['ssn', 'passport', 'license'])
export function nameOf({ fullName, firstName, middleName, lastName }: Identity['values']): string {
  const parts = [firstName, middleName, lastName].map((one) => one?.trim()).filter(Boolean)
  return [fullName?.trim(), parts.join(' ')].find(Boolean) ?? ''
}
export interface ShownField {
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
  return (Object.keys(IDENTITY_FIELDS) as IdentityGroup[]).map((group) => ({
    id: group,
    name: IDENTITY_GROUP_NAMES[group],
    fields: IDENTITY_FIELDS[group].map((key) => ({
      id: key,
      label: IDENTITY_NAMES[key],
      value: content.values[key] ?? '',
      kind: HIDDEN_IDENTITY.has(key) ? 'hidden' : 'text',
    })),
  }))
}
export function groupsOf(content: Content): ShownGroup[] {
  const sections = 'sections' in content ? content.sections : []
  const groups: ShownGroup[] = [
    { id: 'main', name: '', fields: mainOf(content) },
    ...identityGroups(content),
    ...sections.map(({ id, name, fields }) => ({ id, name, fields: fields.map(extraOf) })),
    { id: 'extra', name: '', fields: content.fields.map(extraOf) },
  ]
  return groups
    .map((group) => ({ ...group, fields: group.fields.filter((one) => one.value.trim() !== '') }))
    .filter((group) => group.fields.length > 0)
}
