<script lang="ts">
  import type { Snippet } from 'svelte'
  import { hang, type Hanging, keepFocus, layer } from '../../ui-kit/src/api'

  const {
    from,
    beside = from,
    side,
    align = 'start',
    gap = 4,
    row = false,
    onclose,
    children,
  }: {
    from: HTMLElement | undefined
    beside?: HTMLElement | undefined
    side: NonNullable<Hanging['side']>
    align?: NonNullable<Hanging['align']>
    gap?: number
    row?: boolean
    onclose: () => void
    children: Snippet
  } = $props()
  let node = $state<HTMLElement>()
  $effect(() => layer('app', true, onclose, () => [beside, node]))
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="orden-layer panel"
  class:row
  bind:this={node}
  use:hang={{ side, align, gap, from: from ?? null }}
  onmousedown={(event) => !(event.target instanceof HTMLInputElement) && keepFocus(event)}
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
    max-height: var(--popup-most);
    padding: var(--space-2);
    overflow: hidden auto;
    animation: arrive var(--dur-fast) var(--ease-out);
  }
  .row {
    flex-direction: row;
    gap: 1px;
    width: max-content;
    padding: var(--space-1);
  }
  @keyframes arrive {
    from {
      opacity: 0;
      scale: 0.96;
    }
  }
</style>
