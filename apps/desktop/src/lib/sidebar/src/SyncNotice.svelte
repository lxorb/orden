<script lang="ts">
  import { account } from '../../accounts/src/api'
  import { leftBy } from '../../left-spaces/src/api'
  import { sync } from '../../sync-store/src/api'
  import { workspace } from '../../workspace/src/api'

  const SETTLES = 2000
  const root = $derived(workspace.activeSpace?.root ?? null)
  const paired = $derived(root !== null && (account.signedIn ? sync.remoteIdFor(root) !== null : leftBy(root) !== null))
  const why = $derived.by(() => {
    if (workspace.saveTrouble !== null) return workspace.saveTrouble
    if (!paired || account.unreached) return null
    if (!account.signedIn) return 'Not syncing. This is what this device last saw.'
    if (sync.status === 'error') return `Not syncing: ${sync.lastError ?? 'sync stopped'}.`
    if (sync.status === 'off') return 'Not syncing. Sync is off on this device.'
    return null
  })
  const stands = $derived(why !== null)
  let settled = $state(false)
  $effect(() => {
    if (!stands) return
    const timer = setTimeout(() => (settled = true), SETTLES)
    return () => {
      clearTimeout(timer)
      settled = false
    }
  })
</script>

{#if settled && why !== null}
  <p class="notice" role="status">
    <span>{why}</span>
    {#if !account.signedIn && workspace.saveTrouble === null}
      <button class="orden-chip" onclick={() => (account.form.open = true)}>Sign in</button>
    {/if}
  </p>
{/if}

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    margin: 0 0 var(--space-2);
    padding: var(--space-2) var(--row-pad);
    border-radius: var(--radius-row);
    background: var(--surface-2);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
</style>
