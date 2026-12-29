<script lang="ts">
  import { sought } from '@orden/markdown/words'
  import { tick, untrack } from 'svelte'
  import ActivityMark from './ActivityMark.svelte'
  import { Lit, SearchField } from '../../ui-controls/src/api'
  import { activityName } from './records'
  import { time } from './time.svelte'

  const {
    chosen = null,
    placeholder = 'Activity',
    limit = null,
    focus = true,
    onpick,
    onescape,
  }: {
    chosen?: string | null
    placeholder?: string
    limit?: number | null
    focus?: boolean
    onpick: (activity: string) => void
    onescape: () => void
  } = $props()
  let typed = $state('')
  let field = $state<HTMLInputElement | null>(null)
  const needle = $derived(sought(typed.trim()))
  const shown = $derived.by(() => {
    const found = time.live.filter((one) => sought(one.name).includes(needle))
    return limit !== null && !needle ? found.slice(0, limit) : found
  })
  const fresh = $derived.by(() => {
    const said = activityName(typed)
    const wanted = said.toLocaleLowerCase()
    return said && !shown.some((one) => one.name.toLocaleLowerCase() === wanted) ? said : null
  })
  const NEW = ''
  const rows = $derived([...shown.map((one) => one.id), ...(fresh ? [NEW] : [])])
  const lit = new Lit(() => rows, String)
  $effect(() => {
    if (rows.length && !lit.chosen) untrack(() => lit.set(0))
  })
  $effect(() => {
    if (focus) void tick().then(() => field?.focus())
  })
  function pick(id: string) {
    typed = ''
    lit.set(0)
    onpick(id)
  }
  function create() {
    if (fresh) pick(time.addActivity(fresh).id)
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onescape()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      lit.set(Math.max(0, Math.min(rows.length - 1, lit.at + (event.key === 'ArrowDown' ? 1 : -1))))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (lit.row === NEW) create()
      else if (lit.row !== undefined) pick(lit.row)
    }
  }
</script>

<div class="search">
  <SearchField
    {@attach (node: HTMLInputElement) => {
      field = node
      return () => (field = null)
    }}
    value={typed}
    aria-label="Find an activity"
    {placeholder}
    onvalue={(now: string) => {
      typed = now
      lit.set(0)
    }}
    {onkeydown}
  />
</div>
{#each shown as one, index (one.id)}
  <button
    type="button"
    role="option"
    aria-selected={one.id === chosen}
    class="orden-row is-short"
    class:is-on={one.id === chosen}
    class:is-lit={lit.row === one.id && (needle !== '' || focus)}
    onpointermove={() => lit.set(index)}
    onclick={() => pick(one.id)}
  >
    <ActivityMark activity={one.id} size={16} />
    <span class="orden-row-label" dir="auto">{one.name}</span>
  </button>
{/each}
{#if fresh}
  <button
    type="button"
    role="option"
    aria-selected="false"
    class="orden-row is-short create"
    class:is-lit={lit.row === NEW}
    data-time-create
    onpointermove={() => lit.set(shown.length)}
    onclick={create}
  >
    <span class="plus" aria-hidden="true">+</span>
    <span class="orden-row-label" dir="auto">Create "{fresh}"</span>
  </button>
{/if}

<style>
  .search {
    flex: none;
    margin-bottom: var(--space-1);
  }
  .orden-row {
    flex: none;
  }
  .plus {
    flex: none;
    width: 16px;
    color: var(--accent-word);
    text-align: center;
  }
</style>
