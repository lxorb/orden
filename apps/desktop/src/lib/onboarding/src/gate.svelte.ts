import { account } from '../../accounts/src/api'
import { amend, heardElsewhere, isNative, isRecord, stored, storedText } from '../../platform/src/api'

const KEY = 'orden:setup'
export function aheadOf(native: boolean, read: (key: string) => string | null): 'setup' | null {
  const kept = read(KEY)
  if (kept?.startsWith('{')) return 'setup'
  const fresh = kept === null && read('orden:seeded') === null && read('orden:workspace') === null
  return native && (fresh || kept === '"waiting"') ? 'setup' : null
}
class Gate {
  showing = $state(false)
  guiding = $state(false)
  ahead = $state(aheadOf(isNative, storedText))
  constructor() {
    heardElsewhere([KEY], () => {
      if (this.kept === 'done') this.showing = false
    })
  }
  get kept(): unknown {
    return stored(KEY)
  }
  get owed(): boolean {
    return this.kept === 'waiting' && !this.showing
  }
  owe() {
    amend(KEY, (was) => was() ?? 'waiting')
  }
  keep(next: object | 'done') {
    amend(KEY, (was) => (was() === 'done' ? 'done' : next))
  }
  restore() {
    if (isRecord(this.kept)) this.showing = true
    else if (this.owed && !isNative) this.awaitAccount()
  }
  awaitAccount() {
    this.owe()
    const stop = $effect.root(() => {
      $effect(() => {
        if (!account.user || account.settling) return
        queueMicrotask(() => {
          stop()
          this.open()
        })
      })
    })
  }
  open() {
    if (this.owed) this.showing = true
  }
  letGo() {
    this.ahead = null
  }
  finish() {
    this.showing = false
    this.keep('done')
  }
}
export const gate = new Gate()
