<script lang="ts">
  const {
    box,
    unit,
  }: {
    box: { x: number; y: number; width: number; height: number }
    unit: number
  } = $props()
  const BAND = 88
</script>

<div
  class="slot"
  style:left="{box.x}px"
  style:top="{box.y}px"
  style:width="{box.width}px"
  style:height="{box.height}px"
  style:--unit={unit}
  style:--band="{Math.min(BAND * unit, box.height)}px"
  aria-hidden="true"
>
  <div class="mark">
    <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
    <span>Add a page</span>
  </div>
</div>

<style>
  .slot {
    position: absolute;
    border: calc(1px * var(--unit)) dashed var(--line-strong);
    border-radius: calc(3px * var(--unit));
    background: color-mix(in srgb, var(--surface) 30%, transparent);
    opacity: 0.6;
    pointer-events: none;
  }
  .mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: calc(6px * var(--unit));
    height: var(--band);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: calc(12px * var(--unit));
    line-height: 1.2;
    text-align: center;
    user-select: none;
    -webkit-user-select: none;
  }
  .mark svg {
    width: calc(16px * var(--unit));
    height: calc(16px * var(--unit));
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
    stroke-linecap: round;
  }
</style>
