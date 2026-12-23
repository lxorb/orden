import type { QuickAddPrefill } from '@orden/contracts'
import { KeptSwitch } from '../../platform/src/api'

const smart = new KeptSwitch('orden:quick-add-smart', 'on', 'off', true)
const anywhere = new KeptSwitch('orden:quick-add-anywhere', 'on', 'off', true)
class QuickAddAsk {
  open = $state(false)
  prefill = $state<QuickAddPrefill>({})
  held = $state(false)
  show(prefill: QuickAddPrefill = {}) {
    this.prefill = prefill
    this.open = true
  }
  hide() {
    this.open = false
  }
  get smart(): boolean {
    return smart.on
  }
  get anywhere(): boolean {
    return anywhere.on
  }
  setSmart(on: boolean) {
    smart.set(on)
  }
  setAnywhere(on: boolean) {
    anywhere.set(on)
  }
}
export const quickAdd = new QuickAddAsk()
