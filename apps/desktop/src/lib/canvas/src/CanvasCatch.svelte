<script lang="ts">
  import { pens } from './pens.svelte'
  import { CanvasKey, tick } from '../../ui-controls/src/api'

  const WAYS = [
    { box: false, word: 'Lasso' },
    { box: true, word: 'Rectangle' },
  ]
</script>

<div class="catch">
  <div class="orden-segmented">
    {#each WAYS as one (one.box)}
      <button
        class="orden-press"
        type="button"
        class:on={pens.held.box === one.box}
        title={one.word}
        aria-label={one.word}
        aria-pressed={pens.held.box === one.box}
        onclick={() => {
          tick()
          pens.keep({ box: one.box })
        }}
      >
        {one.word}
      </button>
    {/each}
  </div>

  <CanvasKey
    kind="row"
    name="Include what it touches"
    on={pens.held.partly}
    onpress={() => pens.keep({ partly: !pens.held.partly })}
  />
</div>

<style>
  .catch {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
</style>
