import type { Separator } from '@orden/pass/generate'
import type { Way } from '@orden/pass/keyring'
import type { Flag } from '@orden/pass/monitor'
import type { Strength } from '@orden/pass/strength'
import type {
  CardBrand,
  FieldKind,
  IdentityGroup,
  IdentityKey,
  MatchRule,
  Role,
  Vault,
  VaultColor,
  WifiSecurity,
} from '@orden/pass/types'
import { ITEM_TOO_LONG, type LinkRow, type MemberState, TOO_MANY_ITEMS, TOO_MANY_VAULTS } from '@orden/pass/wire'
import { NOT_YOUR_ROLE } from './sync'
import type { FieldRole } from './channel'
import type { LinkLife } from './link-make'
import type { Scope, Sort, TypeFilter } from './list'
import type { ClipboardClear, Pause, RelockAfter } from './settings'
import type { PassSyncState } from './syncing.svelte'

const MINUTE = 60e3
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
function wordOf<K extends string | number, W = string>(words: Readonly<Record<K, W>>): (key: K) => W {
  return (key) => words[key]
}
export function counted(count: number, unit: string): string {
  return count === 1 ? `1 ${unit}` : `${count} ${unit}s`
}
export const LEFT_BEHIND =
  'Some of Pass on this device could not be carried over from the previous version of Orden. What was synced comes back once Pass is open; changes made here and not yet synced are gone.'
export const supersededWord = wordOf<Way>({
  password: 'The Pass password was changed later on another device. Use that one.',
  recovery: 'The recovery key was made later on another device. Use that one.',
})
export const strengthWord = wordOf<Strength>({ vulnerable: 'Vulnerable', weak: 'Weak', strong: 'Strong' })
export const flagName = wordOf<Flag>({
  compromised: 'Compromised passwords',
  weak: 'Weak passwords',
  reused: 'Reused passwords',
  inactive2fa: 'Inactive 2FA',
  excluded: 'Excluded items',
})
export const colorName = wordOf<VaultColor>({
  purple: 'Purple',
  pink: 'Pink',
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  lime: 'Lime',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  grey: 'Grey',
})
export const filterName = wordOf<TypeFilter>({
  all: 'All',
  login: 'Logins',
  alias: 'Aliases',
  card: 'Cards',
  note: 'Notes',
  identity: 'Identities',
  other: 'Other',
})
export const sortName = wordOf<Sort>({
  recent: 'Most recent',
  title: 'Title A-Z',
  newest: 'Newest',
  oldest: 'Oldest',
})
export function scopeName(scope: Scope, vaults: readonly Vault[]): string {
  switch (scope.kind) {
    case 'all':
      return 'All items'
    case 'trash':
      return 'Trash'
    case 'shared-with-me':
      return 'Shared with me'
    case 'shared-by-me':
      return 'Shared by me'
    case 'vault': {
      const vault = vaults.find((one) => one.id === scope.vault)
      const folder = vault?.folders.find((one) => one.id === scope.folder)
      return folder?.name ?? vault?.name ?? 'Vault'
    }
  }
}
const stateWord = wordOf<PassSyncState, string | null>({
  off: null,
  syncing: 'Syncing…',
  synced: 'Synced',
  unsent: 'Not uploaded yet',
  offline: 'Offline',
  'old-server': 'This account’s server does not have Pass yet',
  conflict: 'This account already has a Pass',
  'other-account': 'This Pass belongs to another account',
})
const TOLD = [NOT_YOUR_ROLE, TOO_MANY_VAULTS, TOO_MANY_ITEMS, ITEM_TOO_LONG]
export function refusedWord(reason: string): string | null {
  return TOLD.includes(reason) ? `Not uploaded, ${reason}` : stateWord('unsent')
}
export function syncWord(state: PassSyncState, store: { readonly overLimit: string | null }): string | null {
  const reason = state === 'unsent' ? store.overLimit : null
  return reason === null ? stateWord(state) : refusedWord(reason)
}
export function relockWord(after: RelockAfter): string {
  return after === 0 ? 'When Orden closes' : counted(after, 'minute')
}
export function clearWord(after: ClipboardClear): string {
  if (after === 0) return 'Never'
  return after < 60 ? counted(after, 'second') : counted(after / 60, 'minute')
}
export const pauseWord = wordOf<Pause>({
  autofill: 'Autofill',
  totp: 'Autofill 2FA codes',
  suggest: 'Suggestions',
  save: 'Offer to save logins',
  passkeys: 'Passkeys',
  autoLogin: 'Sign in automatically',
})
export const roleName = wordOf<Role>({
  viewer: 'Can view',
  editor: 'Can edit',
  manager: 'Can manage',
  owner: 'Owner',
})
export function stateName(state: MemberState, managing: boolean): string {
  switch (state) {
    case 'pending':
      return 'Pending'
    case 'confirm':
      return managing ? 'Waiting for you to confirm' : 'Waiting to be confirmed'
    case 'active':
      return 'Active'
  }
}
export function lifeName(life: LinkLife): string {
  if (life === HOUR) return '1 hour'
  const days = life / DAY
  return days === 7 || days === 14 ? counted(days / 7, 'week') : counted(days, 'day')
}
export function isExpired(link: Pick<LinkRow, 'expires' | 'views' | 'seen'>, now: number): boolean {
  return link.expires <= now || (link.views !== null && link.seen >= link.views)
}
export function expiresIn(expires: number, now: number): string {
  const left = expires - now
  if (left <= 0) return 'Expired'
  if (left >= DAY) return `in ${counted(Math.round(left / DAY), 'day')}`
  if (left >= HOUR) return `in ${counted(Math.round(left / HOUR), 'hour')}`
  return `in ${counted(Math.max(1, Math.round(left / MINUTE)), 'minute')}`
}
export function viewsWord(link: Pick<LinkRow, 'views' | 'seen'>): string {
  return link.views === null ? counted(link.seen, 'view') : `${link.seen} of ${counted(link.views, 'view')}`
}
export const fieldKindLabel = wordOf<FieldKind>({ text: 'Text', hidden: 'Hidden', totp: '2FA code', date: 'Date' })
export const matchLabel = wordOf<MatchRule>({
  domain: 'Site and its subdomains',
  host: 'Exact host',
  exact: 'Exact address',
  prefix: 'Starts with',
  never: 'Never',
})
export const securityLabel = wordOf<WifiSecurity>({
  wpa: 'WPA',
  wpa2: 'WPA2',
  wpa3: 'WPA3',
  wep: 'WEP',
  none: 'None',
})
export const brandLabel = wordOf<CardBrand>({
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  other: 'Other',
})
export const separatorLabel = wordOf<Separator | 'none'>({
  none: 'None',
  hyphen: 'Hyphens',
  space: 'Spaces',
  period: 'Periods',
  comma: 'Commas',
  underscore: 'Underscores',
  digit: 'Numbers',
  digitOrSymbol: 'Numbers and symbols',
})
export const identityGroupName = wordOf<IdentityGroup>({
  personal: 'Personal details',
  address: 'Address details',
  contact: 'Contact details',
  work: 'Work details',
})
export const identityFieldName = wordOf<IdentityKey>({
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
})
export const roleWord = wordOf<FieldRole>({
  username: 'Username',
  email: 'Email',
  password: 'Password',
  'new-password': 'New password',
  totp: '2FA code',
  'cc-name': 'Name on card',
  'cc-number': 'Card number',
  'cc-exp': 'Expiry date',
  'cc-exp-month': 'Expiry month',
  'cc-exp-year': 'Expiry year',
  'cc-csc': 'Security code',
  'given-name': 'First name',
  'additional-name': 'Middle name',
  'family-name': 'Last name',
  name: 'Full name',
  tel: 'Phone',
  'street-address': 'Street',
  'address-line2': 'Floor or apartment',
  'postal-code': 'ZIP or postal code',
  'address-level2': 'City',
  'address-level1': 'State or province',
  country: 'Country',
  organization: 'Organization',
  bday: 'Birthdate',
  unknown: 'Other',
})
