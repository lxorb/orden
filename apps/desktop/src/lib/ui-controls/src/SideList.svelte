<script lang="ts">
  import type { Unlocked } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, fade, fly, LAYER } from '../../platform/src/api'
  import { layer } from '../../ui-kit/src/api'

  const {
    source,
    beside,
    side = 'start',
    label,
    onclose,
    children,
    ...heard
  }: {
    source: Unlocked
    beside: number | null
    side?: 'start' | 'end'
    label: string
    onclose: () => void
    onkeydown?: (event: KeyboardEvent) => void
    children: Snippet
  } = $props()
  let panel = $state<HTMLElement>()
  const over = $derived(beside === null)
  $effect(() => layer(source, over, onclose, () => [panel]))
  $effect(() => {
    if (over) panel?.focus()
  })
</script>

{#if over}
  <div class="orden-scrim scrim" transition:fade|global={{ duration: LAYER.fade }}></div>
{/if}
<aside
  {...heard}
  data-covers={over ? '' : undefined}
  bind:this={panel}
  class:over
  class:end={side === 'end'}
  style:width={beside === null ? undefined : `${beside}px`}
  aria-label={label}
  tabindex="-1"
  transition:fly={{ x: side === 'end' ? 24 : -24, duration: dur(190), easing: cubicOut }}
>
  {@render children()}
</aside>

<style>
  aside {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-inline-end: 1px solid var(--line);
    background: var(--surface);
    font-family: var(--font-ui);
    outline: none;
  }
  aside.end {
    border-inline-start: 1px solid var(--line);
    border-inline-end: none;
  }
  .over {
    position: absolute;
    inset-block: 0;
    inset-inline: 0 auto;
    z-index: var(--z-drawer);
    width: min(86%, 20rem);
    padding-bottom: var(--inset-bottom);
    box-shadow: var(--shadow-lg);
  }
  .over.end {
    inset-inline: auto 0;
  }
  .scrim {
    position: absolute;
    z-index: var(--z-drawer);
  }
</style>
