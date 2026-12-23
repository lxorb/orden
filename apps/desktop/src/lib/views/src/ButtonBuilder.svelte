<script lang="ts">
  import { type Base, BUTTON, type Button, readButtons, withButton } from '@orden/bases'
  import { commandRowsLoaded } from '@orden/contracts'
  import { onMount } from 'svelte'
  import { appCommands } from '../../commands/src/api'
  import { Cross } from '../../ui-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { bare, knownProperties } from './columns'
  import { renameColumns, showColumn } from './edit'
  import type { Kit } from './kit'

  const { kit, column }: { kit: Kit; column?: string | undefined } = $props()
  const live = $derived(kit.live)
  let made = $state<string | undefined>(undefined)
  const name = $derived(made ?? (column?.startsWith(BUTTON) ? column.slice(BUTTON.length) : ''))
  const button = $derived(live.base ? (readButtons(live.base).find((one) => one.name === name) ?? null) : null)
  const keys = $derived(
    live.base
      ? knownProperties(live.base, 'notes', live.rows)
          .filter((one) => one.startsWith('note.'))
          .map(bare)
      : [],
  )
  let rowsIn = $state(false)
  onMount(() => void commandRowsLoaded().then(() => (rowsIn = true)))
  const commands = $derived(
    rowsIn
      ? appCommands()
          .filter((one) => !one.ownWindow && !one.byHand)
          .map((one) => ({ value: one.id, label: one.label }))
      : [],
  )
  const named = (base: Base, wanted: string) => readButtons(base).find((one) => one.name === wanted)
  function write(change: (now: Button) => Partial<Button>) {
    const wanted = name
    kit.change((base) => {
      const now = named(base, wanted)
      if (!now) return base
      const next = { ...now, ...change(now) }
      for (const key of ['task', 'command', 'open'] as const) {
        if (next[key] === '') Reflect.deleteProperty(next, key)
      }
      return withButton(base, wanted, next)
    })
  }
  const setKey = (from: string, change: (value: string) => [string, string][]) =>
    write((now) => ({
      set: Object.fromEntries(
        Object.entries(now.set).flatMap(([key, value]) => (key === from ? change(value) : [[key, value]])),
      ),
    }))
  function rename(words: string) {
    const next = words.trim()
    if (!next || next === name || !live.base || named(live.base, next)) return
    const old = name
    const rows = live.rows
    made = next
    kit.change((base, at) => {
      const now = named(base, old) ?? { set: {}, kept: {} }
      const renamed = withButton(withButton(base, old, null), next, { ...now, name: next })
      return showColumn(
        renameColumns(renamed, (one) => (one === `${BUTTON}${old}` ? `${BUTTON}${next}` : one)),
        at,
        rows,
        `${BUTTON}${next}`,
      )
    })
  }
  const sets = $derived(Object.entries(button?.set ?? {}))
</script>

<input
  class="orden-field"
  value={name}
  aria-label="Name"
  placeholder="Button"
  onchange={(event) => rename(event.currentTarget.value)}
/>

{#if button}
  {#each sets as [key, value], at (at)}
    <div class="row">
      <Select
        label="Property"
        value={key}
        options={(keys.includes(key) ? keys : [key, ...keys]).map((one) => ({
          value: one,
          label: one,
        }))}
        onchange={(next: string) => setKey(key, (now) => [[next, now]])}
      />
      <input
        class="orden-field"
        {value}
        aria-label="Value"
        onchange={(event) => {
          const next = event.currentTarget.value
          setKey(key, () => [[key, next]])
        }}
      />
      <button type="button" class="orden-glyph" title="Remove" aria-label="Remove" onclick={() => setKey(key, () => [])}
        ><Cross small /></button
      >
    </div>
  {/each}
  <button
    type="button"
    class="orden-row is-short adder"
    onclick={() => {
      const key = keys.find((one) => !(one in button.set)) ?? 'status'
      write((now) => ({ set: { [key]: '', ...now.set } }))
    }}
  >
    <span class="orden-row-label">Add</span>
  </button>

  <Select
    label="Command"
    value={button.command ?? ''}
    options={[{ value: '', label: 'Command' }, ...commands]}
    onchange={(command: string) => write(() => ({ command }))}
  />
  <input
    class="orden-field"
    value={button.open ?? ''}
    aria-label="Address"
    placeholder="https://"
    onchange={(event) => {
      const open = event.currentTarget.value
      write(() => ({ open }))
    }}
  />
{/if}

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
  }
  .adder .orden-row-label {
    color: var(--muted);
  }
</style>
