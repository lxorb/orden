import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { RECONCILE_INTERVAL, whileSeen } from '../../platform/src/api'
import { timeDevice } from './device'
import { timeOn } from '../../gates/src/api'
import { accountServer } from './server'
import { time } from './time.svelte'

$effect.root(() => {
  $effect(() => {
    const { known, signIn } = account
    untrack(
      () =>
        void time.opened({
          owner: known?.id ?? null,
          server: known && signIn ? accountServer(signIn) : null,
          device: timeDevice(),
        }),
    )
  })
})
if (typeof window !== 'undefined') {
  if (__ORDEN_APP__ === 'orden') void import('./sense.svelte')
  void import('./reminding')
  whileSeen(() => {
    if (timeOn()) void time.exchange()
  }, RECONCILE_INTERVAL)
}
