<script lang="ts">
  import { type Provider, UNREAD, usage, USAGE_EVERY } from '../../ai-providers/src/api'
  import { whileShown } from '../../panes/src/api'
  import Limits from './Limits.svelte'

  const { account }: { account: Provider } = $props()
  const limits = $derived(usage.of(account.id))
  whileShown(60_000, () => usage.later())
  whileShown(USAGE_EVERY, () => void usage.look(account))
</script>

{#if limits}
  <Limits windows={limits} />
{:else if limits === null}
  <p class="hint">Limits: {UNREAD}</p>
{/if}

<style>
  .hint {
    margin-block: var(--space-2);
  }
</style>
