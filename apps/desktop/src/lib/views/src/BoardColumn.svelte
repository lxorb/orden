<script lang="ts">
  import type { Row } from '@orden/bases'
  import type { Snippet } from 'svelte'
  import { LongList } from '../../windows/src/api'
  import { dragging } from './drag.svelte'
  import { rowKey } from './list-items'

  const {
    rows,
    height,
    card,
  }: {
    rows: readonly Row[]
    height: number
    card: Snippet<[Row, number]>
  } = $props()
  const carried = $derived.by(() => {
    const row = dragging.row
    if (!row) return -1
    const key = rowKey(row)
    return rows.findIndex((one) => rowKey(one) === key)
  })
  const long = new LongList({
    items: () => rows,
    key: rowKey,
    height: () => height,
    stays: () => [carried],
  })
  export const reveal = (index: number): void => long.reach(index)
</script>

<div class="scroll">
  <div
    class="cards"
    {@attach long.follow}
    style:padding-block="{long.above}px {long.below}px"
    style:--card={`${height}px`}
  >
    {#each long.drawn as one (one.key)}
      <div {...one.row} class="slot" data-index={one.away ? undefined : one.at}>
        {@render card(one.item, one.at)}
      </div>
    {/each}
  </div>
</div>

<style>
  .scroll {
    flex: 0 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 var(--space-2);
  }
  .cards {
    position: relative;
    min-height: var(--row-height);
  }
  .slot {
    height: var(--card);
  }
</style>
