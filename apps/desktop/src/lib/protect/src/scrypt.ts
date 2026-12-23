import { scrypt as stretched } from '@noble/hashes/scrypt.js'

export interface Cost {
  n: number
  r: number
  p: number
}
export function scrypt(password: Uint8Array, salt: Uint8Array, { n, r, p }: Cost, length: number): Uint8Array {
  return stretched(password, salt, { N: n, r, p, dkLen: length })
}
