<script lang="ts">
  import { untrack } from 'svelte'
  import { whenLoaded } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { joining } from '../../sharing/src/api'
  import { SignIn } from '../../sign-in/src/api'
  import { settling } from '../../sync-left/src/api'
  import { gate } from './gate.svelte'
  import { setup } from './setup-state.svelte'

  const { phone = null, alone = true }: { phone?: string | null; alone?: boolean } = $props()
  const leave = () => (phone ? setup.finish() : setup.next('account'))
  $effect(() => {
    if (account.form.step !== 'in') return
    untrack(() => (phone || !gate.owes ? gate.keep('done') : setup.entered()))
  })
  function entered() {
    if (phone || gate.kept !== 'done') leave()
    else gate.finish()
  }
  function accepted() {
    whenLoaded(settling, ({ settleLocalNotes }) => void settleLocalNotes().then(() => joining.walkThrough()))
  }
</script>

<SignIn
  name={phone}
  {alone}
  back={setup.canGoBack ? () => setup.back() : null}
  onaccepted={accepted}
  ondone={entered}
  onalone={leave}
/>
