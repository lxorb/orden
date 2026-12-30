import { untrack } from 'svelte'
import { account, AccountOwed } from '../../accounts/src/api'
import { amend, heardElsewhere, isNative, isRecord, stored, storedText } from '../../platform/src/api'
import { joining } from '../../sharing/src/api'
import { viewport } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

const KEY = 'orden:setup'
export function aheadOf(native: boolean, read: (key: string) => string | null): 'setup' | null {
  const kept = read(KEY)
  if (kept?.startsWith('{')) return 'setup'
  const fresh = kept === null && read('orden:seeded') === null && read('orden:workspace') === null
  return native && (fresh || kept === '"waiting"') ? 'setup' : null
}
const asksHere = () => viewport.device === 'desktop'
class Gate {
  showing = $state(false)
  guiding = $state(false)
  ahead = $state(aheadOf(isNative, storedText))
  private readonly answered = new AccountOwed('orden:setup-owed', ['setupOwed'], () => undefined)
  constructor() {
    heardElsewhere([KEY], () => {
      if (this.kept === 'done') this.showing = false
    })
    account.forgetWithSession((_how, user, here) => {
      if (user && here && asksHere()) amend(KEY, (was) => (was() === 'done' ? 'left' : was()))
    })
  }
  get kept(): unknown {
    return stored(KEY)
  }
  get owed(): boolean {
    return this.kept === 'waiting' && !this.showing
  }
  get owes(): boolean {
    return !!account.user?.setupOwed && !this.answered.standing
  }
  owe() {
    amend(KEY, (was) => was() ?? 'waiting')
  }
  keep(next: object | 'done') {
    amend(KEY, (was) => (was() === 'done' ? 'done' : next))
  }
  restore() {
    if (isRecord(this.kept)) this.showing = true
    $effect.root(() => {
      $effect(() => {
        if (account.user) untrack(() => this.follow())
      })
    })
  }
  private follow() {
    if (!account.user) return
    const { kept } = this
    if (kept !== 'done') {
      if (this.owes) {
        if (!this.showing) this.ahead = 'setup'
        this.showing = true
        return
      }
      if (isRecord(kept) && kept.step === 'account') return
      this.showing = false
      this.keep('done')
    }
    if (account.user.setupOwed && asksHere()) this.answered.send({ setupOwed: false })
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
    this.follow()
  }
}
export const gate = new Gate()
const makes = () => !account.signedIn && !workspace.tabs.length
export function firstStart(): void {
  if (!workspace.restored) return
  const { length } = workspace.spaces
  const owed = isNative && gate.owed
  if (account.restoring && (!length || owed)) return
  const invited = joining.invitation !== null || joining.step !== null
  if (isNative && !invited && (length ? owed : makes())) {
    void import('./first-space.svelte').then(({ firstSpace }) => firstSpace.start())
  } else if (!gate.showing) gate.letGo()
}
