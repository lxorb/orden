import { expiryOf, shortExpiry } from '@orden/pass/card'
import type { Card, Identity, Login } from '@orden/pass/types'
import type { FieldRole, PassForm } from './channel'

function valuesBy(form: PassForm, by: Partial<Record<FieldRole, string | null>>): Record<string, string> {
  return Object.fromEntries(
    form.fields.flatMap(({ field, role, visible }) => {
      const value = by[role]
      return visible && value ? [[field, value]] : []
    }),
  )
}
export function loginValues(form: PassForm, login: Login, code: string | null): Record<string, string> {
  return valuesBy(form, {
    username: login.username || login.email,
    email: login.email || login.username,
    password: login.password,
    'new-password': form.kind === 'signup' ? login.password : null,
    totp: code,
  })
}
export function aliasValues(form: PassForm, address: string): Record<string, string> {
  return valuesBy(form, { email: address, username: address })
}
export function generatedValues(form: PassForm, fresh: string): Record<string, string> {
  return valuesBy(form, { 'new-password': fresh })
}
export function cardValues(form: PassForm, card: Card): Record<string, string> {
  const [year = '', month = ''] = expiryOf(card.expiry).split('-')
  return valuesBy(form, {
    'cc-name': card.holder,
    'cc-number': card.number.replace(/[\s-]/g, ''),
    'cc-exp': shortExpiry(card.expiry),
    'cc-exp-month': month,
    'cc-exp-year': year,
    'cc-csc': card.code,
  })
}
export function identityValues(form: PassForm, { values: of }: Identity): Record<string, string> {
  const first = (...given: (string | undefined)[]) => given.find(Boolean) ?? null
  return valuesBy(form, {
    'given-name': first(of.firstName),
    'additional-name': first(of.middleName),
    'family-name': first(of.lastName),
    name: first(of.fullName, [of.firstName, of.middleName, of.lastName].filter(Boolean).join(' ')),
    email: first(of.email, of.workEmail),
    tel: first(of.phone, of.secondPhone, of.workPhone),
    'street-address': first(of.street),
    'address-line2': first(of.floor),
    'postal-code': first(of.zip),
    'address-level2': first(of.city),
    'address-level1': first(of.state, of.county),
    country: first(of.country),
    organization: first(of.organization, of.company),
    bday: first(of.birthdate),
  })
}
