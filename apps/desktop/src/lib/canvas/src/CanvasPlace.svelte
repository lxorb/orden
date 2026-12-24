<script lang="ts">
  import { CanvasKey } from '../../ui-controls/src/api'
  import { isShape } from '@orden/markdown/canvas'
  import { hinted, PLACING } from './glyphs'
  import type { Tool } from '../../plane/src/api'
  import { tools } from './tools.svelte'

  const { onchoose }: { onchoose: (tool: Tool) => void } = $props()
  const firstShape = PLACING.findIndex((one) => isShape(one.id))
</script>

<div class="place">
  {#each PLACING as one, index (one.id)}
    {#if index === firstShape}
      <span class="split"></span>
    {/if}

    <CanvasKey
      kind="row"
      name={one.title}
      icon={one.icon}
      hint={hinted(one)}
      on={tools.which === one.id}
      onpress={() => onchoose(one.id)}
    />
  {/each}
</div>

<style>
  .place {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
  }
  .split {
    grid-column: 1 / -1;
    height: 1px;
    margin: var(--space-1) 0;
    background: var(--line);
  }
</style>
