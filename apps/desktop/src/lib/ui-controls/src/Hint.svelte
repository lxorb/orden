<script lang="ts">
  import Info from 'lucide/dist/esm/icons/info.mjs'
  import { cubicOut } from 'svelte/easing'
  import { hang, layerHolds } from '../../ui-kit/src/api'
  import { dur, fly } from '../../platform/src/api'
  import Glyph from './Glyph.svelte'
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
    class="orden-text orden-reach"
    type="button"
    class:is-up={snug}
    aria-label={text}
    onclick={(event) => {
      event.stopPropagation()
      pressing = false
      open = !open
    }}
    onpointerdown={() => (pressing = true)}
    onpointercancel={() => (pressing = false)}
    onpointerenter={({ pointerType }) => (open ||= pointerType === 'mouse')}
    onpointerleave={({ pointerType }) => (open &&= pointerType !== 'mouse')}
    onfocus={() => (open ||= !pressing)}
    onblur={() => (pressing = open = false)}
    onkeydown={(event) => {
      const shuts = event.key === 'Escape' && open
      if (shuts) open = false
      if (shuts || event.key === 'Enter' || event.key === ' ') event.stopPropagation()
    }}
  >
    <Glyph node={Info} />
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
  :global(.orden-marked-hint) {
    --mark-gap: 5px;
    --mark-size: 16px;
  }
  :global([data-touch] .orden-marked-hint) {
    --mark-size: var(--touch-icon);
  }
  button {
    --mark: var(--icon-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    color: var(--muted);
  }
  .sentence {
    position: fixed;
    z-index: var(--z-bubble);
  }
  :global([data-touch]) button {
    --mark: var(--touch-mark);
  }
</style>
