import { askSheet } from '@orden/contracts'
import { isBoolean, isRecord, isString, Kept, recordOf } from '../../platform/src/api'

const kept = new Kept('orden:export-choice', (saved) =>
  isRecord(saved) && isString(saved.id)
    ? { id: saved.id, optioned: recordOf(saved.optioned, isBoolean) }
    : { id: '', optioned: {} },
)
class Picker {
  open = $state(false)
  last = $state.raw(kept.value)
  show() {
    this.last = kept.value
    this.open = true
    void askSheet('export')
  }
  close() {
    this.open = false
  }
  keep(id: string, optioned: boolean) {
    kept.change((last) => ({ id, optioned: { ...last.optioned, [id]: optioned } }))
    this.last = kept.value
  }
}
export const picker = new Picker()
