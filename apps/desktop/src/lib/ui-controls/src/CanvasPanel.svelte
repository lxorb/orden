<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { LAYER, scale } from '../../platform/src/api'
  import { hang, type Hanging, hear, keepFocus, layer } from '../../ui-kit/src/api'

  const {
    from,
    beside = from,
    side,
    align = 'start',
    gap = 4,
    firm = false,
    row = false,
    onclose,
    children,
  }: {
    from: HTMLElement | undefined
    beside?: HTMLElement | undefined
    side: NonNullable<Hanging['side']>
    align?: NonNullable<Hanging['align']>
    gap?: number
    firm?: boolean
    row?: boolean
    onclose: () => void
    children: Snippet
  } = $props()
  let node = $state<HTMLElement>()
  const pressed = (event: MouseEvent) => !(event.target instanceof HTMLInputElement) && keepFocus(event)
  $effect(() => node && hear(node, { mousedown: pressed }))
  $effect(() => layer('app', true, onclose, () => [beside, node]))
</script>

<div
  class="orden-layer panel"
  class:row
  bind:this={node}
  use:hang={{ side, align, gap, firm, from: from ?? null }}
  in:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
>
  {@render children()}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    box-sizing: border-box;
    width: min(21rem, calc(100vw - 2 * var(--space-2)));
    padding: var(--space-2);
    overflow: hidden auto;
  }
  .row {
    flex-direction: row;
    gap: 1px;
    width: max-content;
    padding: var(--space-1);
  }
</style>
