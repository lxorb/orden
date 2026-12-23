<script lang="ts">
  import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs'
  import { message } from '../../ui-kit/src/api'
  import { LEFT_BEHIND, pass } from '../../pass-sync/src/api'
  import Gate from './Gate.svelte'
  import NewPassword from './NewPassword.svelte'

  const { onmade }: { onmade: (recovery: string) => void } = $props()
  let password = $state<string | null>(null)
  let busy = $state(false)
  let wrong = $state('')
  async function made(event: SubmitEvent) {
    event.preventDefault()
    if (busy || password === null) return
    busy = true
    wrong = ''
    try {
      onmade(await pass.setup(password))
    } catch (error) {
      wrong = message(error, 'Pass could not be set up.')
    } finally {
      busy = false
    }
  }
</script>

<Gate
  icon={ShieldCheck}
  title="Set up Pass"
  line={pass.leftBehind ? LEFT_BEHIND : 'Your Pass password encrypts everything in Pass. Nobody can reset it for you.'}
>
  <form onsubmit={made}>
    <NewPassword label="Pass password" {wrong} onchosen={(next: string | null) => (password = next)} />
    <button class="orden-button" type="submit" disabled={busy || password === null} aria-busy={busy}>
      {busy ? 'Setting up…' : 'Continue'}
    </button>
  </form>
</Gate>
