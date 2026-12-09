<script lang="ts">
  import Info from 'lucide/dist/esm/icons/info.mjs'
  import { cubicOut } from 'svelte/easing'
  import { hang, layerHolds } from '../../ui-kit/src/api'
  import { dur, fly } from '../../platform/src/api'
  import { marked } from './marked'

  const { text, snug = false }: { text: string; snug?: boolean } = $props()
  let open = $state(false)
  let host = $state<HTMLElement>()
  let pressing = false
  function outside(event: PointerEvent) {
    if (open && host && !layerHolds(host, event.target as Node)) open = false
  }
</script>

<svelte:window onpointerdown={outside} />

<span class="explain orden-mark orden-hint" bind:this={host} use:marked={'hint'}
  >&#8288;<button
    type="button"
    class:snug
    aria-label={text}
    onclick={(event) => {
      event.stopPropagation()
      pressing = false
      open = !open
    }}
    onpointerdown={() => (pressing = true)}
    onpointercancel={() => (pressing = false)}
    onpointerenter={(event) => {
      if (event.pointerType === 'mouse') open = true
    }}
    onpointerleave={(event) => {
      if (event.pointerType === 'mouse') open = false
    }}
    onfocus={() => {
      if (!pressing) open = true
    }}
    onblur={() => {
      pressing = false
      open = false
    }}
    onkeydown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation()
        open = false
      }
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
    }}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {#each Info as [tag, attrs], index (index)}
        <svelte:element this={tag} {...attrs} />
      {/each}
    </svg>
  </button>

  {#if open}
    <span
      class="orden-bubble sentence"
      aria-hidden="true"
      use:hang={{ side: 'below', gap: 6, inset: -3 }}
      transition:fly={{ y: -4, duration: dur(120), easing: cubicOut }}>{text}</span
    >
  {/if}
</span>

<style>
  .explain {
    position: relative;
  }
  :global(.orden-marked-hint) {
    --mark-gap: 5px;
    --mark-size: 16px;
  }
  :global([data-touch] .orden-marked-hint) {
    --mark-size: var(--touch-icon);
    --mark-reach: calc((var(--touch-target) - var(--touch-icon)) / 2);
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--muted);
    cursor: default;
    transition: color var(--dur-fast) var(--ease-out);
  }
  button.snug {
    margin-block: calc(var(--mark-size) / -2);
  }
  button:hover {
    color: var(--text-strong);
  }
  button:focus-visible {
    outline-offset: 1px;
  }
  svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.9;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .sentence {
    position: fixed;
    z-index: var(--z-bubble);
  }
  :global([data-touch]) button {
    border-radius: var(--radius-sm);
  }
  :global([data-touch]) button.snug {
    align-items: flex-end;
    padding-block-end: calc((var(--touch-icon) - var(--touch-mark)) / 2);
    margin-block: calc(-2 * var(--mark-reach) - var(--mark-size) / 2) calc(var(--mark-size) / -2);
  }
  :global([data-touch]) svg {
    width: var(--touch-mark);
    height: var(--touch-mark);
  }
</style>
