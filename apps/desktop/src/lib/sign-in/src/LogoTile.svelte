<script lang="ts">
  import Mark from './Mark.svelte'
  import tiles from './tiles.json'

  interface Props {
    size: number
    assemble?: boolean
    class?: string
    app?: string
  }
  const { size, assemble = false, class: extra = '', app = 'orden' }: Props = $props()
  const ground = $derived(Object.hasOwn(tiles, app) ? tiles[app as keyof typeof tiles].ground : null)
</script>

<span
  class="tile {extra}"
  class:own={!!ground}
  style:width="{size}px"
  style:height="{size}px"
  style:border-radius="{size / 4}px"
  style:--from={ground?.[0]}
  style:--to={ground?.[1]}
>
  <Mark {size} {assemble} {app} />
</span>

<style>
  .tile {
    display: block;
    flex: none;
    background: linear-gradient(135deg, #c8ddfa, #e8c9ef);
    box-shadow:
      0 20px 50px -18px rgb(91 75 224 / 0.45),
      inset 0 0 0 1px rgb(255 255 255 / 0.5);
  }
  .tile.own {
    background: linear-gradient(135deg, var(--from), var(--to));
  }
</style>
