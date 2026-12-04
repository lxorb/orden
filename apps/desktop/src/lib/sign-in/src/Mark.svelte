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
  {#if own}
    <path d={own.path} fill-rule="evenodd" />
  {:else}
    {#each ORDEN.bars as [x, y, width, height], at (at)}
      <rect {x} {y} {width} {height} rx={ORDEN.corner} style:--dx="{FROM[at]?.[0]}px" style:--dy="{FROM[at]?.[1]}px" />
    {/each}
  {/if}
</svg>

<style>
  .mark {
    display: block;
  }
  rect,
  path {
    fill: #1b2232;
  }
  .assemble rect {
    animation: snap 0.9s var(--ease-spring) both;
  }
  path {
    transform-origin: 128px 128px;
  }
  .assemble path {
    animation: settle 0.9s var(--ease-spring) both;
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
  @keyframes settle {
    from {
      opacity: 0;
      transform: scale(0.8);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .assemble rect,
    .assemble path {
      animation: none;
    }
  }
</style>
