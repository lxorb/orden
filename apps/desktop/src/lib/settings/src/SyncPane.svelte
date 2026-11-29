<script lang="ts">
  import { localNumber, log, dur, fade } from '../../platform/src/api'
  import { when } from '../../ui-controls/src/api'
  import { type Answer, type Clash, record } from '../../sync-mirror/src/api'
  import { sync } from '../../sync-store/src/api'
  import { syncedCopies } from '../../foreign/src/api'
  import { asking } from '../../sync-client/src/api'
  import { shownName } from '@orden/markdown/note-name'
  import { shownPath } from '@orden/markdown/shown'

  const copies = $derived(syncedCopies(asking.engine))
  let removing = $state(false)
  let copiesGone = $state(false)
  async function removeCopies() {
    removing = true
    try {
      await copies.remove()
      copiesGone = true
    } catch (error) {
      log('warn', `sync: conflict copies stayed on the account - ${String(error)}`)
    } finally {
      removing = false
    }
  }
  async function settle(clash: Clash, answer: Answer) {
    await record.settle(clash, answer)
    sync.nudge()
  }
  function shortPath(path: string): string {
    return shownPath(path.split(/[\\/]/).slice(-2).join('/'))
  }
</script>

{#if asking.engine && asking.held.length}
  <h3>Waiting for you</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    {#each asking.held as note (note.id)}
      <button class="orden-action held" onclick={() => void asking.revisit(note)}>
        <span class="name">{shownName(note.name)}</span>
        <span class="hint">{when(note.theirs.at, 'short')}</span>
      </button>
    {/each}
  </div>
{:else if !asking.engine && record.clashes.length}
  <h3>Waiting for you</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    {#each record.clashes as clash (clash.path)}
      <div class="clash">
        <span class="name">{shortPath(clash.path)}</span>
        <span class="hint">{when(clash.at, 'short')}</span>
        <div class="answers">
          <button class="orden-chip" onclick={() => void settle(clash, 'mine')}> Keep mine </button>
          <button class="orden-chip" onclick={() => void settle(clash, 'theirs')}> Take theirs </button>
          <button class="orden-chip" onclick={() => void settle(clash, 'both')}> Keep both </button>
        </div>
      </div>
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
  h3 {
    margin: var(--space-3) 0 calc(-1 * var(--space-2));
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--muted-strong);
  }
  h3:first-child,
  :global(.orden-pane-head) + h3 {
    margin-top: 0;
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.5;
  }
  :global(.sheet.phone) .card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: hidden;
  }
  :global(.sheet.phone) .clash {
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
  .clash {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    width: 100%;
    padding: var(--space-2) 0;
  }
  .clash .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .answers {
    display: flex;
    gap: var(--space-2);
    width: 100%;
  }
  .held {
    gap: var(--space-3);
  }
  .held .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :global(.sheet.phone) .held {
    padding: 0 var(--touch-pad);
  }
</style>
