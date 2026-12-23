import { eachMinute } from '../../../ui-controls/src/api'

export function thisMinute(): number {
  eachMinute()
  return Date.now()
}
