<script lang="ts">
  import type { Who } from '@orden/chats'
  import { blockedName } from './moderate.svelte'
  import { store } from './source.svelte'

  let failed = $state<Who | null>(null)
  const blocked = $derived(store().blocked)
  async function unblock(who: Who) {
    failed = null
    if (!(await store().unblock(who))) failed = who
  }
</script>

<div class="blocked" data-chat-blocked>
  {#each blocked as who (who)}
    <div class="person" data-blocked={who}>
      <span class="name">{blockedName(who)}</span>
      <button type="button" class="orden-button is-quiet" onclick={() => void unblock(who)}>Unblock</button>
    </div>
    {#if failed === who}
      <p class="failed" role="alert">{blockedName(who)} could not be unblocked. Try again.</p>
    {/if}
  {:else}
    <p class="none">Nobody is blocked. To block somebody, press and hold one of their messages.</p>
  {/each}
</div>

<style>
  .blocked {
    display: flex;
    flex-direction: column;
  }
  .person {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding-inline-start: var(--space-3);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .none,
  .failed {
    margin: 0;
    padding-inline: var(--space-3);
    color: var(--muted-strong);
  }
  .failed {
    color: var(--danger);
  }
</style>
