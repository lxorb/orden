<script lang="ts">
  import Glyph from './Glyph.svelte'
  import { cubicOut } from 'svelte/easing'
  import Pin from 'lucide/dist/esm/icons/pin.mjs'
  import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
  import Puzzle from 'lucide/dist/esm/icons/puzzle.mjs'
  import Settings from 'lucide/dist/esm/icons/settings.mjs'
  import { dur, fly } from '../../platform/src/api'
  import { layer } from '../../ui-kit/src/api'
  import { settingsWindow } from '@orden/contracts'
  import ExtensionGaps from './ExtensionGaps.svelte'
  import ExtensionLink from './ExtensionLink.svelte'
  import { extensions, NOT_WORKING, runs, type Extension } from './extensions.svelte'

  const {
    right,
    onpress,
    onclose,
  }: {
    right: number
    onpress: (one: Extension) => void
    onclose: () => void
  } = $props()
  let bubble = $state<HTMLElement>()
  $effect(() =>
    layer('outside', true, onclose, () => [bubble, ...document.querySelectorAll('[data-opens="extensions"]')]),
  )
</script>

<div
  bind:this={bubble}
  class="extensions orden-bubble is-pressable"
  style:right="{right}px"
  role="dialog"
  aria-label="Extensions"
  transition:fly={{ y: -6, duration: dur(120), easing: cubicOut }}
>
  {#if extensions.list.length}
    <ul class="orden-plain-list">
      {#each extensions.list as one (one.id)}
        <li class:off={!one.enabled}>
          <button
            class="orden-row name"
            disabled={!one.enabled || !runs(one) || (!one.action && !one.options)}
            title={one.problem ? `${one.name}: ${one.problem}` : one.name}
            onclick={() => onpress(one)}
          >
            {#if one.picture}
              <img src={one.picture} alt="" draggable="false" />
            {:else}
              <Glyph icon={Puzzle} />
            {/if}
            <span class="words orden-one-line">{one.name}</span>
          </button>
          {#if one.action && one.enabled && one.cannotRun === null}
            <button
              class="orden-glyph"
              class:is-on={one.pinned}
              title={one.pinned ? 'Unpin' : 'Pin'}
              aria-label={one.pinned ? 'Unpin' : 'Pin'}
              aria-pressed={one.pinned}
              onclick={() => void extensions.pin(one.id, !one.pinned)}
            >
              <Glyph icon={one.pinned ? Pin : PinOff} />
            </button>
          {/if}
          {#if one.cannotRun !== null}
            <p class="why"><strong>{NOT_WORKING}</strong> {one.cannotRun}</p>
            <button class="orden-chip is-quiet danger" onclick={() => void extensions.remove(one.id)}>Remove</button>
          {:else if one.problem}
            <p class="why">{one.problem}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <ExtensionLink look="link" />
  {#if extensions.installing}
    <span class="line sweeping"><span class="done"></span></span>
  {:else if extensions.failed}
    <p class="said">{extensions.failed}</p>
  {:else if extensions.asking}
    <ExtensionGaps gaps={extensions.asking.gaps} asking />
  {/if}

  <button
    class="orden-row manage"
    onclick={() => {
      onclose()
      settingsWindow().show('general')
    }}
  >
    <Glyph icon={Settings} />
    <span class="words orden-one-line">Manage extensions</span>
  </button>
</div>

<style>
  .extensions {
    position: absolute;
    top: 100%;
    z-index: var(--z-float);
    width: min(20rem, calc(100% - var(--space-4)));
    max-width: none;
    max-height: 60vh;
    overflow-y: auto;
    padding: var(--space-1);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  ul {
    display: flex;
    flex-direction: column;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }
  .danger {
    margin-inline-start: var(--space-2);
    color: var(--danger-word);
  }
  .why {
    flex-basis: 100%;
    margin: 0;
    padding: 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
  }
  .name,
  .manage {
    flex: 1;
    min-width: 0;
    color: var(--text);
  }
  .off .name {
    color: var(--muted);
  }
  .name img {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    object-fit: contain;
  }
  .name :global(svg),
  .manage :global(svg) {
    stroke-width: 1.5;
    color: var(--muted);
  }
  .words {
    flex: 1;
  }
  .extensions :global(.link) {
    display: flex;
    padding: var(--space-1);
  }
  .extensions :global(.gaps) {
    padding-inline: var(--space-2);
  }
  .said {
    margin: 0;
    padding: 0 var(--space-2);
    color: var(--danger-word);
    font-size: var(--text-xs);
  }
  .line {
    position: relative;
    height: 2px;
    margin: 0 var(--space-2);
    border-radius: 1px;
    background: var(--line);
    overflow: hidden;
  }
  .done {
    position: absolute;
    inset: 0;
    width: 30%;
    background: var(--accent);
    animation: sweep 1.2s var(--ease-in-out) infinite;
  }
  @keyframes sweep {
    from {
      translate: -100% 0;
    }
    to {
      translate: 340% 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .done {
      animation: none;
    }
  }
</style>
