import { momentOf } from '../../tasks-model/src/api'
import { eachMinute } from '../../ui-controls/src/api'

export function momentNow(): string {
  eachMinute()
  return momentOf()
}
