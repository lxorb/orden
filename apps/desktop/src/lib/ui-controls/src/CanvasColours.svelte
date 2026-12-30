<script lang="ts">
  import { PRESET_COLOURS } from '@orden/markdown/canvas'
  import ColourPicker from './ColourPicker.svelte'
  import { tick } from './tick'

  const {
    colour,
    recent = [],
    bare,
    wheel = true,
    oncolour,
  }: {
    colour: string | null
    recent?: readonly string[]
    bare?: { css: string; title: string } | undefined
    wheel?: boolean
    oncolour: (colour: string | null, kept: boolean) => void
  } = $props()
  let picking = $state(false)
  let seen = $state('')
  const cssOf = (value: string | null) =>
    value === null ? bare?.css : PRESET_COLOURS.some((one) => one === value) ? `var(--canvas-${value})` : value
  const others = $derived(colour !== null && ![...PRESET_COLOURS, ...recent].includes(colour))
  function sees(own: HTMLElement) {
    const css = cssOf(colour)
    own.style.color = css ?? ''
    seen = css ? getComputedStyle(own).color : ''
    own.style.color = ''
  }
  function choose(next: string | null) {
    tick()
    oncolour(next, true)
  }
</script>

{#snippet dot(value: string | null, name: string)}
  {@const css = cssOf(value)}
  <button
    type="button"
    class="orden-dot orden-reach dot"
    class:bare={!css}
    class:on={colour === value}
    title={name}
    aria-label={name}
    aria-pressed={colour === value}
    style:--dot={css}
    onclick={() => choose(value)}
  ></button>
{/snippet}

<div class="colours">
  {#each PRESET_COLOURS as one (one)}{@render dot(one, `Colour ${one}`)}{/each}
  {@render dot(null, bare?.title ?? 'No colour')}
  {#if wheel}
    <button
      type="button"
      class="orden-dot orden-reach dot wheel"
      class:on={others}
      title="Another colour"
      aria-label="Another colour"
      aria-pressed={others}
      aria-expanded={picking}
      onclick={() => {
        tick()
        picking = !picking
      }}
    ></button>
  {/if}
  {#each recent as one (one)}{@render dot(one, 'The colour you used before')}{/each}

  {#if wheel && picking}
    <div class="own" {@attach sees} {@attach (own: HTMLElement) => own.scrollIntoView({ block: 'nearest' })}>
      <ColourPicker
        colour={seen}
        oninput={(hex: string) => oncolour(hex, false)}
        onchange={(hex: string) => choose(hex)}
      />
    </div>
  {/if}
</div>

<style>
  .colours {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 40px));
    gap: var(--space-half);
  }
  .dot {
    --ring: var(--ring-dot);
    display: grid;
    place-items: center;
    width: 100%;
    padding: 0;
    border: none;
    background: none;
  }
  .dot::after {
    content: '';
    width: min(26px, 100%);
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: var(--ring);
    transition:
      scale var(--dur-fast) var(--ease-spring),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .dot.on::after {
    box-shadow:
      var(--ring),
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
  }
  .bare {
    --ring: var(--ring-none);
  }
  .bare::after {
    background: none;
  }
  .wheel::after {
    background: conic-gradient(
      from 0deg,
      var(--canvas-1),
      var(--canvas-2),
      var(--canvas-3),
      var(--canvas-4),
      var(--canvas-5),
      var(--canvas-6),
      var(--canvas-1)
    );
  }
  .own {
    grid-column: 1 / -1;
    padding: var(--space-2) var(--space-half) var(--space-half);
  }
  :global([data-side='above']) .own {
    order: -1;
    padding: var(--space-2) var(--space-half);
  }
  :global([data-touch]) .colours {
    grid-template-columns: repeat(4, var(--touch-target));
    justify-content: space-between;
  }
</style>
