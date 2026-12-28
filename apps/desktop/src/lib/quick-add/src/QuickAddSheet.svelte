<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { layer } from '../../ui-kit/src/api'
  import { fade, LAYER, region, scale } from '../../platform/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { quickAdd } from './asked.svelte'
  import type { Entry } from './entry'
  import QuickAdd from './QuickAdd.svelte'
  import { links } from '../../link-index/src/api'
  import { labelsOf, pickedTodos, todos } from '../../tasks-model/src/api'
  import { ai } from '../../ai-providers/src/api'
  import { addTask } from './write'

  const labels = $derived(labelsOf(pickedTodos(todos.todos, { label: null })))
  const tags = $derived([...new Set([...links.spaceTags.map((one) => one.tag), ...labels])])
  const provider = $derived(__AI__ ? ai.providerFor('ask') : null)
  const think = $derived(
    provider && ((said: string) => import('./ai-entry').then((one) => one.askedEntry(provider, said, tags))),
  )
  $effect(() => layer('app', quickAdd.open, () => quickAdd.hide()))
  const added = async (entry: Entry, open: boolean) => (await addTask(entry, { open })) !== null
</script>

{#if quickAdd.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim scrim" transition:fade={{ duration: LAYER.fade }} onclick={() => quickAdd.hide()}></div>
  <div
    class="orden-screen sheet"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label="Add task"
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    <QuickAdd
      langs={[region()]}
      {tags}
      {think}
      prefill={quickAdd.prefill}
      smart={quickAdd.smart.on}
      onsubmit={added}
      ondone={(open) => {
        if (open) quickAdd.hide()
      }}
      onclose={() => quickAdd.hide()}
    />
  </div>
{/if}

<style>
  .scrim {
    --scrim-z: var(--z-screen);
  }
  .sheet {
    --screen-width: var(--screen-list);
    --screen-bottom: var(--touch-bottom);
    z-index: var(--z-screen);
  }
  :global(:root:not([data-touch])) .sheet {
    overflow: visible;
  }
</style>
