import { fingerprintOf } from '@orden/pass/crypto'
import { isFields, isSignPub, recordIn } from '@orden/pass/shape'
import { type CheckedSignPub, safetyCodeOf } from '@orden/pass/trust'
import type { DeviceRows } from './synced'

export interface PersonKey {
  pub: string
  signPub: string | null
}
export interface CheckedKey extends PersonKey {
  signPub: CheckedSignPub | null
}
export type Known = 'new' | 'seen' | 'confirmed' | 'changed'
export interface Person {
  email: string
  key: PersonKey | null
  code: string | null
  known: Known
}
interface Pinned extends PersonKey {
  confirmed: boolean
}
const PEOPLE = 'people'
export class PersonChanged extends Error {
  constructor(readonly email: string) {
    super('Their key is not the one this device knew. Check their safety code with them again.')
    this.name = 'PersonChanged'
  }
}
function pinnedIn(value: unknown): Pinned | null {
  if (!isFields(value)) return null
  const { pub, signPub, confirmed } = value
  if (typeof pub !== 'string' || typeof confirmed !== 'boolean') return null
  if (!(signPub === null || isSignPub(signPub))) return null
  return { pub, signPub, confirmed }
}
function pinsIn(kept: unknown): Map<string, Pinned> {
  const pins = new Map<string, Pinned>()
  for (const [email, one] of Object.entries(recordIn(kept) ?? {})) {
    const pinned = pinnedIn(one)
    if (pinned) pins.set(email, pinned)
  }
  return pins
}
async function pinsOf(rows: DeviceRows): Promise<Map<string, Pinned>> {
  return pinsIn(await rows.read(PEOPLE))
}
async function keepPin(rows: DeviceRows, email: string, pin: Pinned): Promise<void> {
  await rows.change(PEOPLE, (kept) => Object.fromEntries(pinsIn(kept).set(email, pin)))
}
function sameKey(pin: PersonKey, key: PersonKey): boolean {
  return pin.pub === key.pub && pin.signPub === key.signPub
}
function knownOf(pin: Pinned | undefined, key: PersonKey): Known {
  if (!pin) return 'new'
  if (pin.signPub === null && key.signPub !== null && pin.pub === key.pub) return 'seen'
  if (!sameKey(pin, key)) return 'changed'
  return pin.confirmed ? 'confirmed' : 'seen'
}
export async function codeOf(key: PersonKey): Promise<string> {
  return key.signPub === null
    ? await fingerprintOf(key.pub)
    : await safetyCodeOf({ pub: key.pub, signPub: key.signPub })
}
export async function personOf(rows: DeviceRows, email: string, key: PersonKey | null): Promise<Person> {
  if (key === null) return { email, key, code: null, known: 'new' }
  const known = knownOf((await pinsOf(rows)).get(email), key)
  return { email, key, code: await codeOf(key), known }
}
export async function seenPerson(rows: DeviceRows, email: string, key: PersonKey): Promise<Known> {
  const pin = (await pinsOf(rows)).get(email)
  const known = knownOf(pin, key)
  if (known === 'new' || (known === 'seen' && pin?.signPub !== key.signPub)) {
    await keepPin(rows, email, { ...key, confirmed: false })
  }
  return known
}
export async function confirmedPerson(rows: DeviceRows, person: Person): Promise<Person> {
  if (person.key === null) throw new Error('They have not set up Pass yet.')
  await keepPin(rows, person.email, { ...person.key, confirmed: true })
  return { ...person, known: 'confirmed' }
}
export async function checkedKey(rows: DeviceRows, email: string, key: PersonKey): Promise<CheckedKey | null> {
  const known = knownOf((await pinsOf(rows)).get(email), key)
  if (known === 'changed') throw new PersonChanged(email)
  return known === 'confirmed' ? (key as CheckedKey) : null
}
