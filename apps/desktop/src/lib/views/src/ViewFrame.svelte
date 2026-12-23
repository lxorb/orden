<script lang="ts">
  import { onDestroy } from 'svelte'
  import { arrive, tabKeys } from '../../ui-kit/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { workspace } from '../../workspace/src/api'
  import BoardLayout from './BoardLayout.svelte'
  import CardsLayout from './CardsLayout.svelte'
  import ChartLayout from './ChartLayout.svelte'
  import { dayWhileShown } from './day.svelte'
  import { ghostOwner } from './drag.svelte'
  import DragGhost from './DragGhost.svelte'
  import type { Kit } from './kit'
  import FormLayout from './FormLayout.svelte'
  import TableLayout from './TableLayout.svelte'
  import TimelineLayout from './TimelineLayout.svelte'
  import ViewHead from './ViewHead.svelte'
  import { layoutOf } from './words'

  const { kit, title, focused = false }: { kit: Kit; title: string; focused?: boolean } = $props()
  const live = $derived(kit.live)
  const layout = $derived(layoutOf(live.view?.type ?? 'table'))
  const ghost = ghostOwner()
  onDestroy(ghost.release)
  dayWhileShown()
  function keydown(event: KeyboardEvent) {
    const target = event.target
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) return
    if (shortcuts.pressed('edit.undo', event)) {
      event.preventDefault()
      void workspace.undoFileAction()
      return
    }
    if (shortcuts.pressed('edit.redo', event) || shortcuts.pressed('edit.redo.alt', event)) {
      event.preventDefault()
      void workspace.redoFileAction()
      return
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (shortcuts.pressed('tasks.quick-add', event) && !event.defaultPrevented) {
      event.preventDefault()
      add()
    }
  }
  let board = $state<{ add: () => void }>()
  function add() {
    if (!kit.adds) return
    if (board && (live.view?.orden.rows ?? 'notes') === 'notes') board.add()
    else kit.add()
  }
</script>

<div class="frame" class:compact={kit.compact} {@attach tabKeys(() => focused, keydown)}>
  <ViewHead {kit} {title} onadd={add} />

  {#if live.failed}
    <p class="empty">This base cannot be read</p>
  {:else}
    {#if live.answer?.partial}
      <p class="partial" role="status">{title} took too long to answer.</p>
    {/if}
    {#key layout}
      <div class="body" class:fills={layout === 'kanban' || layout === 'timeline'} in:arrive>
        {#if layout === 'table'}
          <TableLayout {kit} />
        {:else if layout === 'cards'}
          <CardsLayout {kit} />
        {:else if layout === 'kanban'}
          <BoardLayout bind:this={board} {kit} />
        {:else if layout === 'timeline'}
          <TimelineLayout {kit} />
        {:else if layout === 'form'}
          <FormLayout {kit} />
        {:else}
          <ChartLayout {kit} />
        {/if}
      </div>
    {/key}
  {/if}
</div>

{#if ghost.mine()}
  <DragGhost />
{/if}

<style>
  .frame {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--page-ground, var(--bg));
    color: var(--text);
  }
  .frame.compact {
    height: auto;
    max-height: 560px;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .body.fills {
    overflow: hidden;
  }
  .compact .body.fills {
    height: 420px;
  }
  .partial {
    margin: 0;
    padding: var(--space-1) var(--space-3);
    color: var(--muted-strong);
    font-size: var(--text-xs);
  }
  .empty {
    margin: var(--space-4);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-row);
  }
</style>
