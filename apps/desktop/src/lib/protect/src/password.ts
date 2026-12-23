import { base64, randomBytes, same, unbase64, utf8 } from '@orden/pass/bytes'
import type { Hashed } from './protection.svelte'
import type { Cost } from './scrypt'
import { scryptOffThread } from './scrypt-off'

const COST: Cost = { n: 32768, r: 8, p: 1 }
const LENGTH = 32
function derive(password: string, salt: Uint8Array, cost: Cost) {
  return scryptOffThread(utf8(password.normalize('NFC')), salt, cost, LENGTH)
}
export async function hashPassword(password: string, cost: Cost = COST): Promise<Hashed> {
  const salt = randomBytes(16)
  return { ...cost, salt: base64(salt), hash: base64(await derive(password, salt, cost)) }
}
export async function matches(password: string, kept: Hashed): Promise<boolean> {
  return same(unbase64(kept.hash), await derive(password, unbase64(kept.salt), kept))
}
