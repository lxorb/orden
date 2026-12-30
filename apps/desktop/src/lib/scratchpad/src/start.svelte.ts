import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { hub } from '../../hub/src/api'
import { links } from '../../link-index/src/api'
import { every, RECONCILE_INTERVAL, inTurn, isNative, log, sentQuiet, waited } from '../../platform/src/api'
import { padDisk } from './disk'
import { inSide, isScratchpad, padTab } from './is.svelte'
import { takeLeftBehind } from './left-behind'
import { scratchpad } from './pad'
import { accountPad } from './server'
import { PadSync } from './sync'

const AFTER_WRITING = 1_500
const BETWEEN_TRADES = 1_000
const WHILE_SHOWN = 30_000
const PATIENCE = 60_000
const sync = new PadSync(
  scratchpad,
  padDisk(),
  (name, run) => inTurn(() => name, run, PATIENCE),
  (owner) => account.isGone(owner),
  () => waited(BETWEEN_TRADES),
)
let going: Promise<unknown> | null = null
let again = false
function exchange(): void {
  const owner = account.user?.id ?? null
  const { me } = account
  if (!owner || !me) return
  if (going) {
    again = true
    return
  }
  going = sync
    .exchange(owner, accountPad(me))
    .catch((error: unknown) => log('info', `scratchpad: not traded with the account: ${String(error)}`))
    .finally(() => {
      going = null
      if (!again) return
      again = false
      exchange()
    })
}
const soon = sentQuiet(exchange, AFTER_WRITING)
links.hearSaves((path, _words, by) => {
  if (by !== 'arrived' && isScratchpad(path)) soon()
})
hub.on('pad', exchange)
hub.opened(exchange)
takeLeftBehind().catch((error: unknown) => {
  log('warn', `scratchpad: what the last run left is not written yet: ${String(error)}`)
})
const belongs = () =>
  sync
    .belongsTo(() => account.accountId)
    .catch((error: unknown) => log('warn', `scratchpad: not put away yet: ${String(error)}`))
$effect.root(() => {
  $effect(() => {
    if (account.who ?? (account.noAccountForSure && !isNative)) untrack(() => void belongs())
  })
  $effect(() => {
    if (account.me) untrack(exchange)
  })
  $effect(() => {
    if (inSide()) untrack(exchange)
  })
})
if (typeof window !== 'undefined') {
  const visible = () => document.visibilityState === 'visible'
  const ifVisible = () => {
    if (visible()) exchange()
  }
  document.addEventListener('visibilitychange', ifVisible)
  window.addEventListener('online', ifVisible)
  every(() => {
    if (visible() && (inSide() || padTab())) exchange()
  }, WHILE_SHOWN)
  every(ifVisible, RECONCILE_INTERVAL)
}
