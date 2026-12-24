<script lang="ts">
  import { localNumber, dur, fade } from '../../platform/src/api'
  import { when } from '../../ui-controls/src/api'
  import { syncedCopies } from '../../foreign/src/api'
  import { asking } from '../../sync-client/src/api'
  import { shownName } from '@orden/markdown/note-name'
  import { settings } from './window.svelte'

  const copies = $derived(syncedCopies(asking.engine))
  let removing = $state(false)
  let copiesGone = $state(false)
  async function removeCopies() {
    removing = true
    await settings.tried(async () => {
      await copies.remove()
      copiesGone = true
    })
    removing = false
  }
</script>

{#if asking.held.length}
  <h3>Waiting for you</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    {#each asking.held as note (note.id)}
      <button class="orden-action held" onclick={() => void asking.revisit(note)}>
        <span class="name">{shownName(note.name)}</span>
        <span class="hint">{when(note.theirs.at, 'short')}</span>
      </button>
    {/each}
  </div>
{/if}

{#if copies.count && !copiesGone}
  <h3 transition:fade={{ duration: dur(130) }}>Conflict copies from other apps</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    <button class="orden-action held" disabled={removing} onclick={() => void removeCopies()}>
      <span class="name">Remove from sync</span>
      <span class="hint">{localNumber(copies.count)}</span>
    </button>
  </div>
{/if}

<style>
  .held .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .held {
    gap: var(--space-3);
  }
  :global(.sheet.phone) .held {
    padding: 0 var(--touch-pad);
  }
</style>
