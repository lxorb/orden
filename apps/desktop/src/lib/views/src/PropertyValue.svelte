<script lang="ts">
  import type { Property } from '@orden/markdown/properties'
  import { Cross } from '../../ui-kit/src/api'
  import { DateField, Select, TimeField } from '../../ui-controls/src/api'

  const {
    property,
    writable,
    choices = null,
    onwrite,
    onadd,
    onremove,
    autofocus = false,
  }: {
    property: Property
    writable: boolean
    choices?: readonly string[] | null
    onwrite: (value: string | null) => void
    onadd: (said: string) => void
    onremove: (at: number) => void
    autofocus?: boolean
  } = $props()
  const uid = $props.id()
  const offered = $derived(choices?.filter((one) => !property.items.includes(one)) ?? [])
  function onFieldKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === 'Escape') event.currentTarget.value = property.value
    if (event.key !== 'Enter') return
    event.preventDefault()
    event.currentTarget.blur()
  }
  const day = $derived(property.value.slice(0, 10))
  const clock = $derived(property.value.slice(11, 16))
  function addItem(field: HTMLInputElement) {
    const said = field.value.trim()
    field.value = ''
    if (said && !property.items.includes(said)) onadd(said)
  }
  function focusOnMount(node: HTMLElement) {
    if (autofocus) node.focus()
  }
</script>

<span class="value">
  {#if property.kind === 'list'}
    {#each property.items as item, at (`${at}:${item}`)}
      <span class="chip">
        {item}
        {#if writable}
          <button class="chip-off" title="Remove" aria-label="Remove" onclick={() => onremove(at)}
            ><Cross small /></button
          >
        {/if}
      </span>
    {/each}
    {#if writable}
      <input
        class="field add"
        placeholder="Add"
        aria-label="Add"
        list={offered.length ? `${uid}-offered` : undefined}
        use:focusOnMount
        onkeydown={(event) => {
          if (event.key === 'Escape') event.currentTarget.value = ''
          if (event.key !== 'Enter') return
          event.preventDefault()
          addItem(event.currentTarget)
        }}
        onblur={(event) => addItem(event.currentTarget)}
      />
      {#if offered.length}
        <datalist id="{uid}-offered">
          {#each offered as one (one)}<option value={one}></option>{/each}
        </datalist>
      {/if}
    {/if}
  {:else if property.kind === 'checkbox'}
    <input
      type="checkbox"
      class="orden-checkbox"
      checked={property.value.toLowerCase() === 'true'}
      disabled={!writable}
      aria-label={property.key}
      use:focusOnMount
      onchange={(event) => onwrite(event.currentTarget.checked ? 'true' : 'false')}
    />
  {:else if choices && writable}
    <Select
      label={property.key}
      value={property.value}
      options={(choices.includes(property.value) || !property.value ? choices : [property.value, ...choices]).map(
        (one) => ({ value: one, label: one }),
      )}
      {autofocus}
      onchange={(next: string) => onwrite(next || null)}
    />
  {:else if property.kind === 'date' && writable}
    <span class="when">
      <DateField
        label={property.key}
        value={day}
        {autofocus}
        onchange={(next: string) => onwrite(next ? next + property.value.slice(10) : null)}
      />
      {#if property.value.length > 10}
        <TimeField
          label="{property.key} time"
          value={clock}
          onchange={(next: string) => onwrite(next ? `${day} ${next}` : day)}
        />
      {/if}
    </span>
  {:else}
    <input
      class="field"
      type={property.kind === 'number' ? 'number' : 'text'}
      value={property.value}
      readonly={!writable}
      aria-label={property.key}
      use:focusOnMount
      onkeydown={onFieldKey}
      onchange={(event) => onwrite(event.currentTarget.value || null)}
    />
  {/if}
</span>

<style>
  .value {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    min-height: var(--row-height);
    color: var(--text);
  }
  .field {
    min-width: 0;
    width: 100%;
    padding: 0.2em 0.35em;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  .field[type='number'] {
    font-variant-numeric: tabular-nums;
  }
  .when {
    display: flex;
    gap: var(--space-1);
    width: 100%;
    min-width: 0;
  }
  @media (hover: hover) {
    .field:hover:not([readonly]) {
      border-color: var(--line);
    }
  }
  .field.add {
    flex: 1 1 5em;
    width: auto;
    color: var(--muted);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25em;
    max-width: 100%;
    padding: 1px var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }
  .chip-off {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    cursor: default;
    display: grid;
    place-items: center;
    line-height: 1;
    color: var(--muted);
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .chip-off :global(svg) {
    width: 8px;
    height: 8px;
    stroke-width: 1.4;
  }
  @media (hover: hover) {
    .chip:hover .chip-off {
      opacity: 1;
    }
  }
  .chip-off:focus-visible,
  :global([data-touch]) .chip-off {
    opacity: 1;
  }
</style>
