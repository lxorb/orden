<script lang="ts">
  import { toastDoor } from '../../ui-kit/src/api'
  import { invoke, keep, log } from '../../platform/src/api'
  import { SANDBOX_DISMISSED } from './api'

  let showing = $state(false)
  let asking = false
  void invoke<boolean>('sandbox_blocked')
    .then((blocked) => (showing = blocked))
    .catch((error: unknown) => log('error', `sandbox: ${String(error)}`))
  function dismiss() {
    showing = false
    keep(SANDBOX_DISMISSED, __APP_VERSION__)
  }
  async function allow() {
    if (asking) return
    asking = true
    try {
      await invoke('sandbox_allow')
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    } catch (error) {
      log('error', `sandbox: ${String(error)}`)
    }
    asking = false
  }
  const Toast = $derived(toastDoor.one)
  void toastDoor.ask()
</script>

{#if showing && Toast}
  <Toast
    words="Web pages run without Chromium's sandbox here."
    stacked
    at="center"
    actions={[
      { label: 'Dismiss', look: 'quieter', run: dismiss },
      { label: 'Allow', look: 'link', run: () => void allow() },
    ]}
    ongone={dismiss}
  />
{/if}
