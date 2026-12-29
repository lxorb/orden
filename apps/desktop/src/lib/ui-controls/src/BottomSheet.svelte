<script lang="ts">
  import type { Source } from '@orden/contracts'
  import { type Snippet, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, fade, fly } from '../../platform/src/api'
  import { layer, overlays } from '../../ui-kit/src/api'
  import { pullsAway } from './sheet-pull'
  import { trap } from './trap'

  const {
    source,
    open,
    label,
    onclose,
    lands = false,
    children,
  }: {
    source: Source
    open: boolean
    label: string
    onclose: () => void
    lands?: boolean
    children: Snippet
  } = $props()
  let shade = $state<HTMLElement>()
  let sheet = $state<HTMLElement>()
  $effect(() =>
    layer(
      { source, drawn: () => [shade, sheet] },
      open,
      onclose,
      undefined,
      untrack(() => overlays.opener(sheet)),
    ),
  )
</script>

{#if open}
  <div
    bind:this={shade}
    class="orden-scrim shade"
    aria-hidden="true"
    transition:fade={{ duration: dur(130) }}
    onclick={onclose}
  ></div>
  <div
    bind:this={sheet}
    class="sheet"
    role="dialog"
    aria-modal="true"
    aria-label={label}
    data-track-sheet
    data-covers
    data-lands={lands ? '' : undefined}
    tabindex="-1"
    use:trap
    use:pullsAway={onclose}
    transition:fly={{ y: 480, duration: dur(210), easing: cubicOut }}
  >
    <span class="grip" aria-hidden="true"></span>
    {@render children()}
  </div>
{/if}

<style>
  .shade {
    z-index: var(--z-sheet);
  }
  .sheet {
    position: fixed;
    inset: auto var(--inset-right) var(--keyboard) var(--inset-left);
    z-index: var(--z-sheet);
    max-width: 640px;
    max-height: min(80%, calc(100% - var(--keyboard) - var(--inset-top) - var(--space-2)));
    margin: 0 auto;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-2) var(--space-4) var(--space-4);
    border-top: 1px solid var(--line-strong);
    border-bottom: var(--edge-bottom) solid var(--surface);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    background: var(--surface);
    color: var(--text);
    outline: none;
  }
  .grip {
    display: block;
    width: var(--space-6);
    height: var(--space-1);
    margin: 0 auto var(--space-3);
    border-radius: var(--space-1);
    background: var(--line-strong);
  }
</style>
