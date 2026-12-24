<script lang="ts">
  import { invoke, keep, log } from '../../platform/src/api'
  import { SANDBOX_DISMISSED } from './api'
  import Notice from './Notice.svelte'

  let showing = $state(false)
  let asking = false
  const failed = (error: unknown) => log('error', `sandbox: ${String(error)}`)
  void invoke<boolean>('sandbox_blocked')
    .then((blocked) => (showing = blocked))
    .catch(failed)
  function dismiss() {
    showing = false
    keep(SANDBOX_DISMISSED, __APP_VERSION__)
  }
  async function allow() {
    if (asking) return
    asking = true
    try {
      await invoke('sandbox_allow')
      await invoke('restart')
    } catch (error) {
      failed(error)
    }
    asking = false
  }
</script>

<Notice
  {showing}
  words="Web pages run without Chromium's sandbox here."
  label="Allow"
  run={() => void allow()}
  ongone={dismiss}
/>
