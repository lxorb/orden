<script lang="ts">
  import tiles from './tiles.json'

  interface Props {
    size: number
    assemble?: boolean
    app?: string
  }
  const { size, assemble = false, app = 'orden' }: Props = $props()
  const ORDEN = {
    corner: 11,
    bars: [
      [62, 62, 93, 35],
      [160, 62, 35, 93],
      [101, 160, 94, 35],
      [62, 101, 35, 93],
    ],
  }
  const FROM = [
    [-40, 0],
    [0, -40],
    [40, 0],
    [0, 40],
  ]
  const own = $derived(Object.hasOwn(tiles, app) ? tiles[app as keyof typeof tiles] : null)
  const { corner, bars } = $derived(own ?? ORDEN)
</script>

<svg
  class="mark"
  class:assemble
  width={size}
  height={size}
  viewBox="0 0 256 256"
  aria-hidden="true"
  data-app-mark={own ? app : 'orden'}
>
  {#each bars as [x, y, width, height], at (at)}
    <rect {x} {y} {width} {height} rx={corner} style:--dx="{FROM[at]?.[0]}px" style:--dy="{FROM[at]?.[1]}px" />
  {/each}
</svg>

<style>
  .mark {
    display: block;
  }
  rect {
    fill: #1b2232;
  }
  .assemble rect {
    animation: snap 0.9s var(--ease-spring) both;
  }
  .assemble rect:nth-child(2) {
    animation-delay: 0.1s;
  }
  .assemble rect:nth-child(3) {
    animation-delay: 0.2s;
  }
  .assemble rect:nth-child(4) {
    animation-delay: 0.3s;
  }
  @keyframes snap {
    from {
      opacity: 0;
      transform: translate(var(--dx), var(--dy));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .assemble rect {
      animation: none;
    }
  }
</style>
