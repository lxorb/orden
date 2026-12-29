<script lang="ts">
  import CanvasDial from './CanvasDial.svelte'
  import { MARKS } from './glyphs'
  import { LEAST_RUB, MOST_RUB, pens } from './pens.svelte'
  import { CanvasKey, tick } from '../../ui-controls/src/api'

  const { onerase }: { onerase: () => void } = $props()
  const WAYS = [
    { area: false, word: 'Stroke', title: 'A whole stroke at a touch' },
    { area: true, word: 'Area', title: 'Only what is under the nib' },
  ]
  const area = $derived(pens.held.area)
  const wide = $derived(area ? pens.held.rub : pens.held.strokeRub)
</script>

<div class="rub">
  <div class="orden-segmented">
    {#each WAYS as one (one.area)}
      <button
        class="orden-press"
        type="button"
        class:on={area === one.area}
        title={one.title}
        aria-label={one.title}
        aria-pressed={area === one.area}
        onclick={() => {
          tick()
          pens.keep({ area: one.area })
        }}
      >
        {one.word}
      </button>
    {/each}
  </div>

  <div class="wide">
    <span class="ring" style:width="{wide * 2}px" style:height="{wide * 2}px"></span>

    <CanvasDial
      value={wide}
      least={LEAST_RUB}
      most={MOST_RUB}
      step={2}
      label="Width"
      reading={String(wide)}
      onvalue={(rub: number) => pens.keep(area ? { rub } : { strokeRub: rub })}
    />
  </div>

  <CanvasKey
    kind="row"
    look="gone"
    name="Erase everything drawn"
    text="Everything"
    icon={MARKS.bin}
    onpress={onerase}
  />
</div>

<style>
  .rub {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .wide {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .wide :global(.dial) {
    flex: 1;
    min-width: 0;
  }
  .ring {
    flex: none;
    box-sizing: border-box;
    max-width: 68px;
    max-height: 68px;
    border-radius: 50%;
    border: 1.5px dashed var(--muted);
    background: var(--surface-2);
    transition:
      width var(--dur-fast) var(--ease-out),
      height var(--dur-fast) var(--ease-out);
  }
</style>
