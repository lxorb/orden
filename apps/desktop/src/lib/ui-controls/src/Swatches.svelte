<script lang="ts">
  import ColourPicker from './ColourPicker.svelte'
  import type { PairField, SwatchOption } from './swatch'

  const {
    options,
    label,
    chosen,
    onchoose,
    onpoint,
    pair,
  }: {
    options: SwatchOption[]
    label: string
    chosen: string
    onchoose: (value: string) => void
    onpoint?: ((value: string | null) => void) | undefined
    pair?: PairField | undefined
  } = $props()
  let picking = $state<number | null>(null)
  function pick(which: number, colour: string, kept: boolean) {
    if (!pair) return
    const [first, second] = pair.get()
    const next: [string, string] = which === 0 ? [colour, second] : [first, colour]
    if (kept) pair.set(...next)
    else pair.preview(...next)
  }
</script>

<div class="swatches" role="group" aria-label={label} onpointerleave={() => onpoint?.(null)}>
  {#each options as one (one.value)}
    <button
      type="button"
      class="swatch"
      class:active={chosen === one.value}
      title={one.label}
      aria-label={one.label}
      aria-pressed={chosen === one.value}
      style:--swatch={one.colour}
      onpointermove={() => onpoint?.(one.value)}
      onclick={() => onchoose(one.value)}
    ></button>
  {/each}

  {#if pair}
    {@const own = pair.own()}
    {#each pair.get() as colour, which (which)}
      <button
        type="button"
        class="swatch picked"
        class:active={own}
        class:wheel={!own}
        class:open={picking === which}
        title="Another colour"
        aria-label="Another colour"
        aria-expanded={picking === which}
        style:--swatch={own ? colour : undefined}
        onclick={() => (picking = picking === which ? null : which)}
      ></button>
    {/each}
    {#if picking !== null}
      {@const which = picking}
      <div class="own">
        <ColourPicker
          colour={pair.get()[which] ?? '#7c5cff'}
          oninput={(hex: string) => pick(which, hex, false)}
          onchange={(hex: string) => pick(which, hex, true)}
        />
      </div>
    {/if}
  {/if}
</div>

<style>
  .swatches {
    --swatch-edge: color-mix(in srgb, var(--text) 12%, transparent);
    --swatch-size: 24px;
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  :global(.orden-setting-value.is-wrapping) > .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, var(--swatch-size));
    justify-content: space-between;
    padding: 4px;
  }
  .swatch {
    position: relative;
    width: var(--swatch-size);
    height: var(--swatch-size);
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: inset 0 0 0 1px var(--swatch-edge);
    cursor: default;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .swatch:hover {
      transform: scale(1.12);
    }
  }
  .swatch.active {
    background: none;
  }
  .swatch.active::before,
  .swatch.active::after {
    content: '';
    position: absolute;
    border-radius: 50%;
    background: var(--swatch);
  }
  .swatch.active::before {
    inset: -4px;
  }
  .swatch.active::after {
    inset: 0;
    box-shadow:
      inset 0 0 0 1px var(--swatch-edge),
      0 0 0 2px var(--surface);
  }
  .picked {
    overflow: visible;
  }
  .wheel {
    --swatch: conic-gradient(#bfddfb, #c4ece0, #efe3c6, #fbdcc4, #f1c4d6, #ddd0f7, #bfddfb);
  }
  .picked.open {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .own {
    flex: 1 0 100%;
    max-width: 280px;
    grid-column: 1 / -1;
  }
  @media (forced-colors: active) {
    .swatch {
      forced-color-adjust: none;
    }
    .swatch.active {
      outline: 2px solid Highlight;
      outline-offset: 5px;
    }
  }
  :global([data-touch]) .swatches {
    --swatch-size: var(--touch-target);
    gap: 12px;
  }
</style>
