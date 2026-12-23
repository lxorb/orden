import { untilLoaded } from '@orden/contracts'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { RECONCILE_INTERVAL, whileSeen } from '../../platform/src/api'
import { timeDevice } from './device'
import { timeOn } from '../../gates/src/api'
import { accountServer } from './server'
import { time } from './time.svelte'

$effect.root(() => {
  $effect(() => {
    const { accountId, signIn } = account
    untrack(
      () =>
        void time.opened({
          owner: accountId,
          server: accountId && signIn ? accountServer(signIn) : null,
          device: timeDevice(),
        }),
    )
  })
})
if (typeof window !== 'undefined') {
  if (__ORDEN_APP__ === 'orden') void untilLoaded(() => import('./sense.svelte'))
  void untilLoaded(() => import('./reminding'))
  whileSeen(() => {
    if (timeOn()) void time.exchange()
  }, RECONCILE_INTERVAL)
}
