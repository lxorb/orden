<script lang="ts">
  import { type Base, columnIn } from '@orden/bases'
  import { Select } from '../../ui-controls/src/api'
  import { OPERATOR_CHOICES, OPERATORS, rowFor, takesValue, type ValueRow } from './filter-rows'
  import { propertyChoices } from './words'

  const {
    base,
    properties,
    row,
    onchange,
  }: {
    base: Base | null
    properties: readonly string[]
    row: ValueRow
    onchange: (row: ValueRow) => void
  } = $props()
  const column = $derived(columnIn(row.property))
</script>

<Select
  label="Property"
  value={column}
  options={propertyChoices(base, properties, column)}
  onchange={(next: string) => onchange(rowFor(next, row.op, row.value))}
/>
<Select
  label="Compare"
  value={row.op}
  options={OPERATOR_CHOICES}
  onchange={(next: string) => {
    const op = OPERATORS.find((one) => one === next)
    if (op) onchange({ ...row, op })
  }}
/>
{#if takesValue(row.op)}
  <input
    class="orden-field value"
    value={row.value}
    aria-label="Value"
    onchange={(event) => onchange({ ...row, value: event.currentTarget.value })}
  />
{/if}

<style>
  .value {
    min-width: 0;
  }
</style>
