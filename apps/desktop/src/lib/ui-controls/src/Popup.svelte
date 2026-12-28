<script lang="ts">
  import type { Source } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import type { HTMLAttributes } from 'svelte/elements'
  import { dur, fade, fly } from '../../platform/src/api'
  import { hang, layer, viewport } from '../../ui-kit/src/api'

  interface Props extends HTMLAttributes<HTMLDivElement> {
    source: Source
    open: boolean
    title: string | undefined
    from: HTMLElement | undefined
    opener?: HTMLElement | null
    above?: boolean
    rows?: boolean
    onclose: () => void
    children: Snippet
  }
  const { source, open, title, from, opener, above = false, rows = false, onclose, children, ...rest }: Props = $props()
  let node = $state<HTMLElement>()
  let scrim = $state<HTMLElement>()
  $effect(() => layer({ source, drawn: () => [scrim, node] }, open, onclose, () => [from, node], opener))
</script>

{#if open && viewport.touch}
  <div
    bind:this={scrim}
    class="orden-scrim scrim"
    aria-hidden="true"
    transition:fade={{ duration: dur(130) }}
    onclick={onclose}
  ></div>
  <div
    {...rest}
    class="sheet"
    class:rows
    data-covers
    bind:this={node}
    transition:fly={{ y: 32, duration: dur(220), easing: cubicOut }}
  >
    {#if title}<p class="heading orden-quiet">{title}</p>{/if}
    {@render children()}
  </div>
{:else if open}
  <div
    {...rest}
    class="orden-layer pop"
    class:rows
    style:min-width={rows && from ? `${from.offsetWidth}px` : undefined}
    bind:this={node}
    use:hang={{ side: above ? 'above' : 'below', gap: 4, from: from ?? null }}
    transition:fly={{ y: above ? 4 : -4, duration: dur(120), easing: cubicOut }}
  >
    {@render children()}
  </div>
{/if}

<style>
  .pop {
    z-index: var(--z-menu);
  }
  .pop.rows {
    max-height: 280px;
    overflow-y: auto;
  }
  .scrim {
    --scrim-z: var(--z-menu);
    --scrim-ink: 55%;
    --scrim-blur: 2px;
  }
  .sheet {
    position: fixed;
    inset-inline: 0;
    bottom: var(--keyboard);
    z-index: var(--z-menu);
    display: flex;
    flex-direction: column;
    padding-bottom: var(--touch-bottom);
    background: var(--surface);
    border-top: 1px solid var(--line-strong);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    box-shadow: var(--shadow-lg);
  }
  .sheet.rows {
    max-height: min(70dvh, calc(100dvh - var(--keyboard) - var(--inset-top)));
  }
  .heading {
    flex: none;
    padding: var(--touch-pad) calc(var(--space-4) + var(--space-1)) 0;
    font-family: var(--font-ui);
    font-weight: var(--weight-strong);
  }
  .rows > .heading {
    padding-bottom: var(--space-2);
  }
</style>
