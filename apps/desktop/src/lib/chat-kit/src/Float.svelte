<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fly, LAYER } from '../../platform/src/api'
  import { BottomSheet } from '../../ui-controls/src/api'
  import { closeOnBack, overlays, viewport } from '../../ui-kit/src/api'
  import { type Box, placeNear } from './place'

  const {
    at,
    end = false,
    label,
    width = 'auto',
    onclose,
    children,
  }: {
    at: Box | null
    end?: boolean
    label: string
    width?: string
    onclose: () => void
    children: Snippet
  } = $props()
  let layer = $state<HTMLElement>()
  let measuredWidth = $state(0)
  let measuredHeight = $state(0)
  const sheet = $derived(viewport.device === 'phone')
  const place = $derived(
    at
      ? placeNear(
          at,
          { width: measuredWidth, height: measuredHeight },
          { width: window.innerWidth, height: window.innerHeight - viewport.keyboard },
          end,
        )
      : { left: 0, top: 0 },
  )
  $effect(() => (at && !sheet ? overlays.show(onclose, () => [layer]) : undefined))
  $effect(() => closeOnBack(!!at && !sheet, onclose))
</script>

{#if sheet}
  <BottomSheet open={at !== null} {label} {onclose} lands>
    <div class="sheeted">{@render children()}</div>
  </BottomSheet>
{:else if at}
  <div
    class="float orden-layer"
    bind:this={layer}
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
    max-height: min(420px, calc(100dvh - var(--keyboard) - 16px));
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
