import { asRecord, isString, parsed } from '../../platform/src/api'

export interface Kept {
  id: string
  label: string
  finished: boolean
}
export const keptText = (kept: Kept): string => JSON.stringify(kept)
export function readKept(text: string): Kept | null {
  const { id, label, finished } = asRecord(parsed(text))
  return isString(id) && isString(label) ? { id, label, finished: finished === true } : null
}
