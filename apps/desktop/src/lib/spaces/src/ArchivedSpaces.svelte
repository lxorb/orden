<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { Mascot } from '../../mascot/src/api'
  import { dur, slide } from '../../platform/src/api'
  import { roleOf } from '../../sharing/src/api'
  import { type Space, spaceFolder, workspace } from '../../workspace/src/api'
  import { deleteSpace } from './api'
  import SpaceBadge from './SpaceBadge.svelte'
  import { archivedSpaces, unarchiveSpace } from './space-archive'

  const archived = $derived(archivedSpaces())
  const removed = $derived(workspace.heldSpaces.filter((one) => one.removed !== undefined))
  let busy = $state(false)
  async function held(run: () => Promise<void>) {
    busy = true
    try {
      await run()
    } finally {
      busy = false
    }
  }
  const theirs = (space: Space) => roleOf(space.root) !== 'owner'
  const given = (space: Space) => ['write', 'read'].includes(roleOf(space.root) ?? '')
</script>

<div class="card" data-archived-spaces>
  {#each archived as space (space.id)}
    <div class="orden-setting row" transition:slide={{ duration: dur(180), easing: cubicOut }}>
      <SpaceBadge {space} />
      <span class="name">
        <span class="title orden-one-line">{space.name}</span>
        {#if given(space)}<small>Shared with you</small>{/if}
      </span>
      <span class="acts orden-acts">
        <button
          class="orden-chip"
          disabled={busy || workspace.openedArchived === space.id}
          onclick={() => void held(() => workspace.openArchived(space.id))}>Open</button
        >
        <button class="orden-chip" disabled={busy} onclick={() => unarchiveSpace(space)}>Unarchive</button>
        <button class="orden-chip is-danger" disabled={busy} onclick={() => void held(() => deleteSpace(space))}>
          {theirs(space) ? 'Leave' : 'Delete'}
        </button>
      </span>
    </div>
  {/each}
  {#each removed as space (space.id)}
    <div class="orden-setting row" transition:slide={{ duration: dur(180), easing: cubicOut }}>
      <span class="name"><span class="title orden-one-line">{space.name}</span></span>
      <button
        class="orden-chip"
        disabled={busy}
        onclick={() => void held(async () => (await spaceFolder()).chooseFolder(workspace, space))}
        >Choose folder</button
      >
    </div>
  {/each}
  {#if !archived.length && !removed.length}
    <div class="empty">
      <Mascot mood="bored" size={40} />
      <p class="said">No archived spaces</p>
      <p class="hint">Archive a space from its menu to put it away without deleting it.</p>
    </div>
  {/if}
</div>

<style>
  .row .name {
    display: flex;
    flex-direction: column;
  }
  .row small {
    margin-block-start: var(--space-half);
    font-weight: 400;
  }
  .acts {
    flex-wrap: wrap;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-6) var(--space-4);
    text-align: center;
  }
  .empty .said {
    margin: var(--space-2) 0 0;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
</style>
