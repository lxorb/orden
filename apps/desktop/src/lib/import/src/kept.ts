import { asRecord, isString } from '../../platform/src/api'
import { parsedJson } from './said'

export interface Kept {
  id: string
  space: string
  from: string | null
  label: string
  finished: boolean
  made: boolean
}
export const keptText = (kept: Kept): string => JSON.stringify(kept)
export function readKept(text: string): Kept | null {
  const one = asRecord(parsedJson(text))
  if (!isString(one.id) || !isString(one.space) || !isString(one.label)) return null
  return {
    id: one.id,
    space: one.space,
    label: one.label,
    from: isString(one.from) ? one.from : null,
    finished: one.finished === true,
    made: one.made !== false,
  }
}
