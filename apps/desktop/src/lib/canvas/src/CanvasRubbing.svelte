<script lang="ts">
  import { rubAcross } from './cursor'
  import { boxStyle } from './placed'

  const { at, reach, whole, unit }: { at: { x: number; y: number }; reach: number; whole: boolean; unit: number } =
    $props()
  const across = $derived(rubAcross({ size: reach, whole }) * unit)
</script>

<div
  class="rubbing"
  class:whole
  style={boxStyle({ x: at.x, y: at.y, width: across, height: across })}
  style:border-width="{1.5 * unit}px"
></div>

<style>
  .rubbing {
    position: absolute;
    box-sizing: border-box;
    translate: -50% -50%;
    border-radius: 50%;
    border-style: solid;
    border-color: var(--muted-strong);
    background: color-mix(in srgb, var(--surface) 35%, transparent);
    pointer-events: none;
    z-index: var(--z-tools);
  }
  .whole {
    border-style: dashed;
  }
</style>
