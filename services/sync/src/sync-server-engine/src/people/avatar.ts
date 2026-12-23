import { isHash, objectIn } from '../../../sync-server/src/api'

export interface Avatar {
  s: string
  l: string
}
export function avatarIn(raw: string | null): Avatar | null {
  const held = objectIn(raw)
  return held && isHash(held.s) && isHash(held.l) ? { s: held.s, l: held.l } : null
}
