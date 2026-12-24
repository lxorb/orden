<script lang="ts">
  import { fromTodoist } from '@orden/bases'
  import { region } from '../../platform/src/api'
  import ConditionRow from './ConditionRow.svelte'
  import { holdsOf, knownProperties } from './columns'
  import { edited, setFilter, setViewOrden } from './edit'
  import { type FilterRow, type FilterRows, filterOf, rowFor, rowsOf, takesValue, type ValueRow } from './filter-rows'
  import type { Kit } from './kit'
  import Adder from './Adder.svelte'
  import Remove from './Remove.svelte'

  const { kit }: { kit: Kit } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const holds = $derived(live.base ? holdsOf(live.base, live.rows) : undefined)
  const rows = $derived(rowsOf(view?.filters, holds))
  const kinds = $derived(view?.orden.rows ?? 'notes')
  const properties = $derived(live.base ? knownProperties(live.base, kinds, live.rows) : [])
  let drafts = $state.raw<{ at: number; row: FilterRow }[]>([])
  const listed = $derived.by(() => {
    const all = rows.rows.map((row) => ({ row, draft: false }))
    for (const { at, row } of drafts) all.splice(at, 0, { row, draft: true })
    return all
  })
  let typed = $state('')
  const EXAMPLE = 'today & #work | overdue'
  function write(change: (now: FilterRows) => FilterRows) {
    const asked = holds
    void kit.changed((base, at) => setFilter(base, at, filterOf(change(rowsOf(base.views[at]?.filters, asked)), asked)))
  }
  const unfinished = ({ op, value }: ValueRow) =>
    takesValue(op) && !(op === 'tag' ? value.replace(/^#/, '') : value).trim()
  function changeRow(at: number, row: ValueRow | null) {
    const shown = rows.rows
    const was = listed
    const written = was.slice(0, at).filter((one) => !one.draft).length
    const draft = row && unfinished(row) ? row : null
    const said = draft ? null : row
    if (!was[at]?.draft) write((now) => ({ ...now, rows: edited(now.rows, shown, written, said) }))
    else if (said) write((now) => ({ ...now, rows: [...now.rows.slice(0, written), said, ...now.rows.slice(written)] }))
    drafts = was.flatMap((one, index) => {
      if (index === at) return draft ? [{ at, row: draft }] : []
      return one.draft ? [{ at: !row && index > at ? index - 1 : index, row: one.row }] : []
    })
  }
  function add() {
    const property = kinds === 'notes' ? (properties.find((one) => one.startsWith('note.')) ?? 'file.name') : 'task.due'
    drafts = [...drafts, { at: listed.length, row: rowFor(property) }]
  }
  function readTyped() {
    const words = typed.trim()
    if (!words) return
    try {
      const [first] = fromTodoist(words, { lang: region(), today: live.today })
      if (first !== undefined) {
        kit.change(setFilter, first)
        typed = ''
      }
    } catch {
      // Words Todoist's grammar cannot read stay in the field to be corrected.
    }
  }
  const describe = (filter: unknown): string => (typeof filter === 'string' ? filter : JSON.stringify(filter))
</script>

<div class="orden-field query">
  <input
    bind:value={typed}
    aria-label="Filter"
    placeholder={EXAMPLE}
    onkeydown={(event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        readTyped()
      }
    }}
  />
</div>

{#if kinds !== 'notes'}
  <button
    type="button"
    class="orden-chip completed"
    class:is-on={view?.orden.showCompleted === true}
    aria-pressed={view?.orden.showCompleted === true}
    onclick={() => {
      const next = view?.orden.showCompleted === true ? undefined : true
      kit.change(setViewOrden, { showCompleted: next })
    }}>Show completed</button
  >
{/if}

{#if listed.length > 1}
  <div class="orden-segmented join" role="tablist">
    <button
      type="button"
      role="tab"
      class:on={rows.join === 'and'}
      aria-selected={rows.join === 'and'}
      onclick={() => write((now) => ({ ...now, join: 'and' }))}>All</button
    >
    <button
      type="button"
      role="tab"
      class:on={rows.join === 'or'}
      aria-selected={rows.join === 'or'}
      onclick={() => write((now) => ({ ...now, join: 'or' }))}>Any of them</button
    >
  </div>
{/if}

{#each listed as { row }, at (at)}
  <div class="row">
    {#if 'kept' in row}
      <code class="kept orden-one-line">{describe(row.kept)}</code>
    {:else}
      <ConditionRow base={live.base} {properties} {row} onchange={(next: ValueRow) => changeRow(at, next)} />
    {/if}
    <Remove onclick={() => changeRow(at, null)} />
  </div>
{/each}

<Adder label="Add a filter" onclick={add} />

<style>
  .query input {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  .completed {
    align-self: flex-start;
  }
  .join {
    align-self: flex-start;
  }
  .join button {
    padding: 0 var(--space-3);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
  }
  .kept {
    grid-column: 1 / 4;
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
</style>
