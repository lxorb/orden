<script lang="ts">
  import { quietly } from '../../platform/src/api'
  import { ADD_MARK } from './marks'
  import { addNote } from './add'
  import { type Place, valuesAt } from './columns'
  import type { Kit } from './kit'

  const {
    kit,
    places,
  }: {
    kit: Kit
    places: readonly Place[]
  } = $props()
  let typing = $state(false)
  let words = $state('')
  let field = $state<HTMLInputElement>()
  let making = false
  export function open() {
    typing = true
    queueMicrotask(() => field?.focus())
  }
  async function commit(again: boolean) {
    const title = words.trim()
    const base = kit.live.base
    if (!title || !base || making) {
      if (!again) typing = false
      return
    }
    making = true
    words = ''
    let path: string | null = null
    try {
      const properties = valuesAt(base, kit.live.rows, places)
      path = await addNote(base, kit.live.at, kit.home, { title, open: false, properties })
    } catch (error: unknown) {
      quietly(error)
      if (!words) words = title
      typing = true
      return
    } finally {
      making = false
      if (!path) words ||= title
    }
    if (again) field?.focus()
    else if (path) typing = false
  }
</script>

{#if typing}
  <div class="card">
    <input
      class="field"
      bind:this={field}
      bind:value={words}
      aria-label="New page"
      placeholder="Untitled"
      onkeydown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          void commit(true)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          words = ''
          typing = false
        }
      }}
      onblur={() => void commit(false)}
    />
  </div>
{:else}
  <button type="button" class="orden-glyph is-worded new" data-new-page onclick={open}>
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d={ADD_MARK} /></svg>
    New page
  </button>
{/if}

<style>
  .card {
    box-sizing: border-box;
    margin: 0 var(--space-2) var(--space-2);
    padding: 7px var(--space-3);
    border: 1px solid var(--accent-line);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .field {
    width: 100%;
    padding: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .new {
    gap: var(--space-2);
    width: calc(100% - 2 * var(--space-1));
    margin: 0 var(--space-1) var(--space-1);
  }
  @media (hover: hover) {
    .new:hover {
      color: var(--text);
    }
  }
  .new svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
</style>
