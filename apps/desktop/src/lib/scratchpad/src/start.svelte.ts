import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { hub } from '../../hub/src/api'
import { links } from '../../link-index/src/api'
import { every, RECONCILE_INTERVAL, inTurn, isNative, log, samePath, sentQuiet, waited } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { padDisk } from './disk'
import { inSide, isScratchpad, padRoot, padTab } from './is.svelte'
import { takeFromDeleted, takeLeftBehind } from './left-behind'
import { handedOver, handing, scratchpad } from './pad'
import { accountPad } from './server'
import { PadSync } from './sync'

const AFTER_WRITING = 1_500
const BETWEEN_TRADES = 1_000
const WHILE_SHOWN = 30_000
const PATIENCE = 60_000
let hurry = (): void => undefined
const rests = () =>
  padRoot() === null
    ? Promise.race([waited(BETWEEN_TRADES), new Promise<void>((done) => (hurry = done))])
    : Promise.resolve()
const sync = new PadSync(
  scratchpad,
  padDisk(),
  (name, run) => inTurn(() => name, run, PATIENCE),
  (owner) => account.isGone(owner),
  rests,
)
let again = false
function exchange(): void {
  const owner = account.user?.id ?? null
  const { me } = account
  if (!owner || !me) return
  if (handing.over) {
    again = true
    return
  }
  const server = accountPad(me)
  handing.over = (padRoot() === null ? sync.exchange(owner, server) : sync.joins(owner, server))
    .catch((error: unknown) => log('info', `scratchpad: not traded with the account: ${String(error)}`))
    .finally(() => {
      handing.over = null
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
async function belongs(): Promise<void> {
  if (padRoot() !== null) {
    hurry()
    exchange()
    return
  }
  await sync.belongsTo(() => account.accountId)
  await takeFromDeleted()
}
async function followedBy(tabs: typeof workspace.tabs): Promise<void> {
  await handedOver()
  const path = await scratchpad.where()
  for (const { id, path: before } of tabs) {
    if (before === null || samePath(before, path)) continue
    const [was, now] = [await workspace.glance(before), await workspace.glance(path)]
    const tab = workspace.tabById(id)
    if (now && tab) {
      workspace.turnTo(tab, now.note, path, tab)
      workspace.scheduleSession()
    }
    for (const one of [now, was]) one?.release()
  }
}
function unlessFails(what: string, done: Promise<void>): void {
  done.catch((error: unknown) => log('warn', `scratchpad: ${what}: ${String(error)}`))
}
unlessFails('what the last run left is not written yet', takeLeftBehind())
$effect.root(() => {
  $effect(() => {
    void padRoot()
    if (account.who ?? (account.noAccountForSure && !isNative))
      untrack(() => unlessFails('not put away yet', belongs()))
  })
  $effect(() => {
    void padRoot()
    const tabs = workspace.tabs.filter((one) => isScratchpad(one.path))
    untrack(() => unlessFails('a tab stays on the pad of before', followedBy(tabs)))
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
