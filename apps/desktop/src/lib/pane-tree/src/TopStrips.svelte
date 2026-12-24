<script lang="ts">
  import TopStrips from './TopStrips.svelte'
  import { type Frame, tracks } from '../../panes/src/api'
  import { workspace } from '../../workspace/src/api'
  import { Tabs } from '../../tab-strip/src/api'

  const {
    frame,
    start = true,
    end = true,
  }: {
    frame: Frame
    start?: boolean
    end?: boolean
  } = $props()
  const split = $derived(frame.kind === 'split' ? frame : null)
</script>

{#if split}
  <div
    class="split"
    class:sliding={workspace.panes.sliding?.split === split.id}
    style:grid-template-columns={tracks(split)}
  >
    {#each split.parts as part, at (part.frame.id)}
      {#if at > 0}<span></span>{/if}
      <TopStrips frame={part.frame} start={start && at === 0} end={end && at === split.parts.length - 1} />
    {/each}
  </div>
{:else}
  <div class="slot" class:start class:finish={end} data-top-strip={frame.id}>
    <Tabs paneId={frame.id} caption />
  </div>
{/if}

<style>
  .split {
    display: grid;
    min-width: 0;
    transition: grid-template-columns var(--dur-base) var(--ease-out);
  }
  .split.sliding {
    transition: none;
  }
  .slot {
    display: flex;
    align-items: stretch;
    min-width: 0;
    overflow: clip;
  }
  .slot.start {
    padding-inline-start: var(--strip-lead, 0px);
  }
  .slot.finish {
    padding-inline-end: var(--strip-end, 0px);
  }
  .slot > :global(.strip) {
    pointer-events: auto;
  }
</style>
