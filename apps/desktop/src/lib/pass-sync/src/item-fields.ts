import { totpIn } from '@orden/pass/totp'
import type { Field, FieldKind, IdentityGroup, IdentityKey, Section } from '@orden/pass/types'
import { newId } from './rows'
import { fieldKindLabel } from './words'

export const IDENTITY_FIRST: Record<IdentityGroup, readonly IdentityKey[]> = {
  personal: ['fullName', 'email', 'phone'],
  address: ['organization', 'street', 'zip', 'city', 'state', 'country'],
  contact: ['ssn', 'passport', 'license', 'website', 'x', 'secondPhone'],
  work: ['company', 'jobTitle'],
}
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
