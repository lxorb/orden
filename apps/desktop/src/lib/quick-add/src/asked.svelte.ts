import type { QuickAddPrefill } from '@orden/contracts'
import { KeptSwitch } from '../../platform/src/api'

class QuickAddAsk {
  open = $state(false)
  prefill = $state<QuickAddPrefill>({})
  held = $state(false)
  readonly smart = new KeptSwitch('orden:quick-add-smart', 'on', 'off', true)
  readonly anywhere = new KeptSwitch('orden:quick-add-anywhere', 'on', 'off', true)
  show(prefill: QuickAddPrefill = {}) {
    this.prefill = prefill
    this.open = true
  }
  hide() {
    this.open = false
  }
}
export const quickAdd = new QuickAddAsk()
