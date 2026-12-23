<script lang="ts">
  import { inBase, type SelectOption } from '@orden/bases'
  import { Cross } from '../../ui-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { asOneUndo, writeEach } from './act'
  import { reorderDrag } from './reorder-drag'
  import { bare, optionAt, optionsAt } from './columns'
  import { addOption, type Changes, placed, removeOption, setBaseOrden, setOption, setOptions } from './edit'
  import type { Kit } from './kit'
  import { reprefixed } from './options'
  import { renameOption } from './board-menus'
  import ToneDot from './ToneDot.svelte'

  const { kit, column }: { kit: Kit; column: string } = $props()
  const live = $derived(kit.live)
  const key = $derived(bare(column))
  const options = $derived(live.base ? optionsAt(live.base, column) : [])
  const id = $derived(live.base?.orden.id?.property === key ? live.base.orden.id : null)
  const GROUPS = [
    { value: '', label: 'None' },
    { value: 'todo', label: 'To do' },
    { value: 'doing', label: 'Doing' },
    { value: 'done', label: 'Done' },
  ]
  const change = (value: string, next: Changes<SelectOption>) =>
    kit.change((base) => setOption(base, column, value, next))
  function add() {
    kit.change((base) => {
      let value = 'New option'
      for (let count = 2; optionAt(base, column, value); count++) value = `New option ${count}`
      return addOption(base, column, value)
    })
  }
  const place = (moving: string, target: string, after: boolean) =>
    kit.change((base) =>
      setOptions(base, column, (now) => {
        const carried = now.find((option) => option.value === moving)
        const beside = now.find((option) => option.value === target)
        return carried && beside ? placed(now, carried, beside, after) : now
      }),
    )
  function prefix(words: string) {
    const base = live.base
    if (!base || !id) return
    const next = words.trim().replace(/\s+/g, '-')
    if (next === id.prefix) return
    const own = live.rows.filter((row) => inBase(base, row, live.context))
    const notes = reprefixed(own, id.property, id.prefix, next)
    void asOneUndo([
      () => kit.changed((one) => setBaseOrden(one, 'id', { ...id, prefix: next })),
      () => writeEach(notes),
    ])
  }
</script>

{#if id}
  <label class="row prefix">
    <span class="key">Prefix</span>
    <input
      class="orden-field"
      value={id.prefix}
      aria-label="Prefix"
      onchange={(event) => prefix(event.currentTarget.value)}
    />
  </label>
{:else}
  <div class="options">
    {#each options as option (option.value)}
      <div class="row orden-place" data-option={option.value}>
        <span
          class="grip"
          aria-hidden="true"
          use:reorderDrag={{ id: option.value, among: 'option', touch: true, place }}>⠿</span
        >
        <ToneDot
          tone={option.tone}
          ontone={(tone: string | null) => change(option.value, { tone: tone ?? undefined })}
        />
        <input
          class="orden-field"
          value={option.value}
          aria-label="Value"
          onchange={(event) => renameOption(kit, column, option.value, event.currentTarget.value)}
        />
        <Select
          label="Status"
          value={option.group ?? ''}
          options={GROUPS}
          onchange={(group: string) =>
            change(option.value, {
              group: group === 'todo' || group === 'doing' || group === 'done' ? group : undefined,
            })}
        />
        <button
          type="button"
          class="orden-glyph"
          title="Remove"
          aria-label="Remove"
          onclick={() => kit.change((base) => removeOption(base, column, option.value))}><Cross small /></button
        >
      </div>
    {/each}
  </div>

  <button type="button" class="orden-row is-short adder" onclick={add}>
    <span class="orden-row-label">Add</span>
  </button>
{/if}

<style>
  .row {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr) minmax(0, 0.7fr) auto;
    align-items: center;
    gap: var(--space-2);
  }
  .options {
    --place-gap: var(--space-2);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .grip {
    color: var(--muted);
    cursor: grab;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }
  .prefix {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .key {
    color: var(--muted-strong);
  }
  .adder .orden-row-label {
    color: var(--muted);
  }
</style>
