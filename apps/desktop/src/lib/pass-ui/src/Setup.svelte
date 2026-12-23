<script lang="ts">
  import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs'
  import { LEFT_BEHIND, pass } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Gate from './Gate.svelte'
  import NewPassword from './NewPassword.svelte'

  const { onmade }: { onmade: (recovery: string) => void } = $props()
  let password = $state<string | null>(null)
  const doing = new Doing()
  function made(event: SubmitEvent) {
    event.preventDefault()
    const chosen = password
    if (chosen === null) return
    void doing.run(async () => {
      onmade(await pass.setup(chosen))
    }, 'Pass could not be set up.')
  }
</script>

<Gate
  icon={ShieldCheck}
  title="Set up Pass"
  line={pass.leftBehind ? LEFT_BEHIND : 'Your Pass password encrypts everything in Pass. Nobody can reset it for you.'}
>
  <form onsubmit={made}>
    <NewPassword label="Pass password" wrong={doing.wrong} onchosen={(next: string | null) => (password = next)} />
    <button class="orden-button" type="submit" disabled={doing.busy || password === null} aria-busy={doing.busy}>
      {doing.busy ? 'Setting up…' : 'Continue'}
    </button>
  </form>
</Gate>
