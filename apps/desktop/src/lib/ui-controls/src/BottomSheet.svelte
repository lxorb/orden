<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, fade, fly } from '../../platform/src/api'
  import { closeOnBack, overlays } from '../../ui-kit/src/api'
  import { pullsAway } from './sheet-pull'
  import { trap } from './trap'

  const {
    open,
    label,
    onclose,
    lands = false,
    children,
  }: { open: boolean; label: string; onclose: () => void; lands?: boolean; children: Snippet } = $props()
  $effect(() => (open ? overlays.show(onclose) : undefined))
  $effect(() => closeOnBack(open, onclose))
  function escaped(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onclose()
  }
</script>

{#if open}
  <div class="orden-scrim shade" aria-hidden="true" transition:fade={{ duration: dur(130) }} onclick={onclose}></div>
  <div
    class="sheet"
    role="dialog"
    aria-modal="true"
    aria-label={label}
    data-track-sheet
    data-covers
    data-lands={lands ? '' : undefined}
    tabindex="-1"
    onkeydown={escaped}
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
    left: 0;
    right: 0;
    bottom: var(--keyboard, 0px);
    z-index: var(--z-sheet);
    max-width: 640px;
    max-height: min(80%, calc(100% - var(--keyboard, 0px) - var(--inset-top, 0px) - var(--space-2)));
    margin: 0 auto;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-2) var(--space-4) var(--space-4);
    border-top: 1px solid var(--line-strong);
    border-bottom: var(--edge-bottom) solid var(--surface);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    background: var(--surface);
    color: var(--text);
    box-shadow: none;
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
