<script lang="ts">
  import { pass } from '../../pass-sync/src/api'
  import NewPassword from './NewPassword.svelte'

  const { ondone, oncancel }: { ondone: () => void; oncancel?: () => void } = $props()
  let old = $state('')
  let password = $state<string | null>(null)
  let busy = $state(false)
  let wrong = $state(false)
  const asksOld = $derived(!pass.mustChangePassword)
  const ready = $derived((!asksOld || old !== '') && password !== null)
  async function changed(event: SubmitEvent) {
    event.preventDefault()
    if (busy || !ready || password === null) return
    busy = true
    const ok = await pass.changePassword(old, password)
    busy = false
    wrong = !ok
    if (ok) ondone()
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
      aria-invalid={wrong}
      bind:value={old}
      oninput={() => (wrong = false)}
    />
  {/if}
  <NewPassword
    label="New Pass password"
    wrong={wrong ? 'Wrong password' : ''}
    onchosen={(next: string | null) => (password = next)}
  />
  <div class="pass-buttons">
    {#if oncancel}
      <button class="orden-button is-quiet" type="button" onclick={oncancel}>Cancel</button>
    {/if}
    <button class="orden-button" type="submit" disabled={busy || !ready} aria-busy={busy}> Change password </button>
  </div>
</form>

<style>
  .change {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
</style>
