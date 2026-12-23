<script lang="ts">
  import { pass } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import NewPassword from './NewPassword.svelte'

  const { ondone, oncancel }: { ondone: () => void; oncancel?: () => void } = $props()
  let old = $state('')
  let password = $state<string | null>(null)
  const doing = new Doing()
  const asksOld = $derived(!pass.mustChangePassword)
  const ready = $derived((!asksOld || old !== '') && password !== null)
  function changed(event: SubmitEvent) {
    event.preventDefault()
    const next = password
    if (!ready || next === null) return
    void doing.run(async () => {
      if (await pass.changePassword(old, next)) ondone()
      else doing.wrong = 'Wrong password'
    }, 'This device could not keep the key.')
  }
</script>

<form class="change" onsubmit={changed}>
  {#if asksOld}
    <input
      class="orden-field"
      type="password"
      autocomplete="current-password"
      placeholder="Current Pass password"
      aria-label="Current Pass password"
      aria-invalid={doing.wrong !== ''}
      bind:value={old}
      oninput={() => (doing.wrong = '')}
    />
  {/if}
  <NewPassword label="New Pass password" wrong={doing.wrong} onchosen={(next: string | null) => (password = next)} />
  <div class="pass-buttons">
    {#if oncancel}
      <button class="orden-button is-quiet" type="button" onclick={oncancel}>Cancel</button>
    {/if}
    <button class="orden-button" type="submit" disabled={doing.busy || !ready} aria-busy={doing.busy}>
      Change password
    </button>
  </div>
</form>

<style>
  .change {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
</style>
