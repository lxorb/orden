<script lang="ts">
  import { PRESET_COLOURS } from '@orden/markdown/canvas'
  import ColourPicker from './ColourPicker.svelte'
  import { tick } from './tick'

  const {
    colour,
    recent = [],
    none = true,
    bare,
    wheel = true,
    oncolour,
  }: {
    colour: string | null
    recent?: readonly string[]
    none?: boolean
    bare?: { css: string; title: string }
    wheel?: boolean
    oncolour: (colour: string | null) => void
  } = $props()
  let picking = $state(false)
  const DOTS = PRESET_COLOURS.map((one) => ({ colour: one, css: `var(--canvas-${one})` }))
  function choose(next: string | null) {
    tick()
    oncolour(next)
  }
</script>

<div class="colours">
  {#each DOTS as dot (dot.colour)}
    <button
      type="button"
      class="dot"
      class:on={colour === dot.colour}
      title="Colour {dot.colour}"
      aria-label="Colour {dot.colour}"
      aria-pressed={colour === dot.colour}
      style:--dot={dot.css}
      onclick={() => choose(dot.colour)}
    ></button>
  {/each}

  {#if none}
    <button
      type="button"
      class="dot"
      class:bare={!bare}
      class:on={colour === null}
      title={bare?.title ?? 'No colour'}
      aria-label={bare?.title ?? 'No colour'}
      aria-pressed={colour === null}
      style:--dot={bare?.css}
      onclick={() => choose(null)}
    ></button>
  {/if}

  {#if wheel}
    <button
      type="button"
      class="dot wheel"
      class:on={picking}
      title="Another colour"
      aria-label="Another colour"
      aria-expanded={picking}
      onclick={() => {
        tick()
        picking = !picking
      }}
    ></button>
  {/if}

  {#each recent as one (one)}
    <button
      type="button"
      class="dot"
      class:on={colour === one}
      title="The colour you used before"
      aria-label="The colour you used before"
      aria-pressed={colour === one}
      style:--dot={one}
      onclick={() => choose(one)}
    ></button>
  {/each}

  {#if wheel && picking}
    <div class="own">
      <ColourPicker colour={colour?.startsWith('#') ? colour : '#7c5cff'} onchange={(hex: string) => choose(hex)} />
    </div>
  {/if}
</div>

<style>
  .colours {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 40px));
    gap: 2px;
  }
  .dot {
    display: grid;
    place-items: center;
    width: 100%;
    height: 40px;
    padding: 0;
    border: none;
    background: none;
    cursor: default;
  }
  .dot::after {
    content: '';
    display: block;
    width: min(26px, 100%);
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 28%, transparent);
    transition:
      scale var(--dur-fast) var(--ease-spring),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .dot:hover::after {
    scale: 1.12;
  }
  .dot:active::after {
    scale: 1.04;
  }
  .dot.on::after {
    box-shadow:
      inset 0 0 0 1px color-mix(in srgb, var(--text) 28%, transparent),
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
  }
  .bare::after {
    background: none;
    box-shadow: inset 0 0 0 2px var(--muted);
  }
  .bare.on::after {
    box-shadow:
      inset 0 0 0 2px var(--muted),
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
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
    padding: var(--space-2) 2px 2px;
  }
</style>
