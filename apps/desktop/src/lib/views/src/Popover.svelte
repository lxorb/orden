<script lang="ts">
  import type { Source } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { hang, layer } from '../../ui-kit/src/api'
  import { fly, LAYER } from '../../platform/src/api'

  const {
    source,
    open,
    onclose,
    label,
    children,
    start = false,
  }: {
    source: Source
    open: boolean
    onclose: () => void
    label: string
    children: Snippet
    start?: boolean
  } = $props()
  let box = $state<HTMLElement>()
  $effect(() =>
    layer({ source, drawn: () => [box] }, open, onclose, () => [
      box,
      ...document.querySelectorAll('[data-opens-popover], .orden-layer, [role=listbox], [role=menu]'),
    ]),
  )
</script>

{#if open}
  <div
    class="pop orden-layer"
    bind:this={box}
    use:hang={{ gap: 4, align: start ? 'start' : 'end' }}
    role="dialog"
    aria-label={label}
    tabindex="-1"
    transition:fly={{ y: 6, duration: LAYER.rise, easing: cubicOut }}
    onkeydown={(event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onclose()
    }}
  >
    {@render children()}
  </div>
{/if}

<style>
  .pop {
    z-index: var(--z-menu);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: min(440px, calc(100vw - 32px));
    max-height: min(60vh, 520px);
    padding: var(--space-3);
    overflow-y: auto;
    font-family: var(--font-ui);
    font-size: var(--text-row);
  }
</style>
