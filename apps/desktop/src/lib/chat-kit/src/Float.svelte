<script lang="ts">
  import type { Source } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fly, LAYER } from '../../platform/src/api'
  import { BottomSheet } from '../../ui-controls/src/api'
  import { type Box, layer, popupRoom, viewport } from '../../ui-kit/src/api'
  import { placeNear } from './place'

  const {
    source,
    at,
    end = false,
    label,
    width = 'auto',
    onclose,
    children,
  }: {
    source: Source
    at: Box | null
    end?: boolean
    label: string
    width?: string
    onclose: () => void
    children: Snippet
  } = $props()
  let box = $state<HTMLElement>()
  let measuredWidth = $state(0)
  let measuredHeight = $state(0)
  const sheet = $derived(viewport.device === 'phone')
  const place = $derived(
    at ? placeNear(at, { width: measuredWidth, height: measuredHeight }, popupRoom(), end) : { left: 0, top: 0 },
  )
  $effect(() => layer({ source, drawn: () => [box] }, !!at && !sheet, onclose, () => [box]))
</script>

{#if sheet}
  <BottomSheet {source} open={at !== null} {label} {onclose} lands>
    <div class="sheeted">{@render children()}</div>
  </BottomSheet>
{:else if at}
  <div
    class="float orden-layer"
    bind:this={box}
    bind:clientWidth={measuredWidth}
    bind:clientHeight={measuredHeight}
    style:left="{place.left}px"
    style:top="{place.top}px"
    style:--float-width={width}
    role="dialog"
    aria-label={label}
    tabindex="-1"
    transition:fly={{ y: 6, duration: LAYER.rise, easing: cubicOut }}
  >
    {@render children()}
  </div>
{/if}

<style>
  .float {
    position: fixed;
    z-index: var(--z-menu);
    width: var(--float-width);
    max-width: calc(100vw - 16px);
    max-height: min(420px, var(--popup-most));
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    color: var(--text);
  }
  .sheeted {
    display: flex;
    flex-direction: column;
    margin-inline: calc(-1 * var(--space-2));
    font-family: var(--font-ui);
    font-size: var(--text-row);
    color: var(--text);
  }
</style>
