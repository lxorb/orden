<script lang="ts">
  import { retried, Unloaded } from '../../ui-kit/src/api'
  import type { Arrived } from '@orden/contracts'
  import { labelsOf, type Todo, titledOf, todos } from '../../tasks-model/src/api'
  import { keepShared, lastShared, placeFor, previewOf, type SharePlace, shareSheet } from '../../share-sheet/src/api'

  const { arrived, words, onsaved }: { arrived: Arrived; words: string; onsaved: (made: Todo | null) => void } =
    $props()
  const APP = 'todo'
  const ALL = 'all'
  const NONE = ''
  // svelte-ignore state_referenced_locally
  const preview = previewOf(arrived)
  const places = $derived<SharePlace[]>([
    { id: NONE, label: 'No label' },
    ...labelsOf(todos.todos, { done: true }).map((one) => ({ id: one, label: one, mark: 'label' })),
  ])
  const last = lastShared(APP).places[ALL]
  let open = $state(true)
  // svelte-ignore state_referenced_locally
  let title = $state<string | null>(words)
  let picked = $state<string | null>(null)
  let trouble = $state('')
  const place = $derived(placeFor(places, picked ?? last))
  let busy = $state(false)
  async function save() {
    const typed = (title ?? '').trim()
    if (!typed || place === null || busy) return
    const label = place
    busy = true
    const made = await todos.add({ ...titledOf(typed), labels: label ? [label] : [] })
    busy = false
    trouble = made.ok ? '' : 'The todo could not be added. Try again.'
    if (!made.ok) return
    keepShared(APP, ALL, label)
    open = false
    onsaved(made.value)
  }
  function cancel() {
    open = false
    onsaved(null)
  }
  const sheet = retried(shareSheet)
</script>

{#await sheet() then { default: ShareSheet }}
  <ShareSheet
    {open}
    heading="Add to Orden Todo"
    {preview}
    {title}
    ontitle={(typed: string) => (title = typed)}
    placesLabel="Label"
    {places}
    {place}
    onplace={(id: string) => (picked = id)}
    action="Add"
    {busy}
    {trouble}
    onsave={() => void save()}
    oncancel={cancel}
  >
    {#snippet placeMark(one: SharePlace)}
      <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
        {#if one.mark}<path d="M10 4 8 20M16 4l-2 16M4.5 9h15M4 15h15" />{:else}<path
            d="M4.5 6.5h15M4.5 12h15M4.5 17.5h9"
          />{/if}
      </svg>
    {/snippet}
  </ShareSheet>
{:catch}
  <Unloaded />
{/await}

<style>
  .mark {
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
