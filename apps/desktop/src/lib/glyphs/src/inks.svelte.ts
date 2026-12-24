import { isRecord, stored, wordsHash, quietly } from '../../platform/src/api'
import type { Ink } from './ink'
import type { Told } from './measure'

const kept = stored('orden:inks')
const seen = $state<Told>(isRecord(kept) ? (kept as Told) : {})
export const inks = () => import('./measure')
export function inkOf(src: string | null | undefined, keeps = true): Ink | undefined {
  if (!src) return undefined
  const id = wordsHash(src)
  const told = seen[id]
  if (told === undefined)
    void inks()
      .then((one) => one.measure(src, id, seen, keeps))
      .catch(quietly)
  return told === 'own' ? undefined : told
}
