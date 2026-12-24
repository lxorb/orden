<script lang="ts">
  import type { Point } from '../../plane/src/api'

  const { points, unit }: { points: readonly Point[]; unit: number } = $props()
  const path = $derived(`M ${points.map(({ x, y }) => `${Math.round(x)} ${Math.round(y)}`).join(' L ')} Z`)
</script>

<svg class="lasso" aria-hidden="true" width="1" height="1">
  <path class="ground" d={path} style:stroke-width="{4 * unit}px" />
  <path
    class="line"
    d={path}
    style:stroke-width="{1.5 * unit}px"
    style:stroke-dasharray="{5 * unit}
    {4 * unit}"
  />
</svg>

<style>
  .lasso {
    position: absolute;
    left: 0;
    top: 0;
    overflow: visible;
    pointer-events: none;
    z-index: var(--z-grip);
  }
  .lasso path {
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .ground {
    fill: color-mix(in srgb, var(--accent) 14%, transparent);
    stroke: var(--surface);
  }
  .line {
    fill: none;
    stroke: var(--accent);
  }
  @media (forced-colors: active) {
    .ground {
      stroke: Canvas;
    }
    .line {
      stroke: Highlight;
    }
  }
</style>
