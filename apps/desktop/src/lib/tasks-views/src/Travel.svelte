<script lang="ts">
  import { DateField } from '../../ui-controls/src/api'
  import type { Shown } from './shown.svelte'

  const { shown }: { shown: Shown } = $props()
</script>

<div class="travel" data-todos-travel>
  <DateField
    form="chip"
    label="Travel in time"
    value={shown.travelled ?? ''}
    clearable={false}
    fromToday
    onchange={(day: string) => shown.travel(day)}
  />
  {#if shown.travelled !== null}
    <button type="button" class="orden-chip" data-todos-back-to-today onclick={() => shown.travel(null)}
      >Back to today</button
    >
  {/if}
</div>

<style>
  .travel {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
