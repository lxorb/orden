<script lang="ts">
  import ColourPicker from './ColourPicker.svelte'
  import type { PairField, SwatchOption } from './swatch'

  const {
    options,
    label,
    chosen,
    onchoose,
    onpoint,
    own,
  }: {
    options: SwatchOption[]
    label: string
    chosen: string
    onchoose: (value: string) => void
    onpoint?: ((value: string | null) => void) | undefined
    own?: true | PairField | undefined
  } = $props()
  const START = '#7c5cff'
  let picking = $state<number | null>(null)
  const wheels = $derived.by(() => {
    if (!own) return []
    if (own !== true) return own.get().map((colour) => ({ colour, on: own.own() }))
    const hex = /^#[0-9a-f]{6}$/i.test(chosen)
    const offered = options.find((one) => one.value === chosen)
    return [{ colour: hex ? chosen : (offered?.colour ?? START), on: hex && !offered }]
  })
  function pick(which: number, colour: string, kept: boolean) {
    if (own === true) {
      if (kept) onchoose(colour)
      return
    }
    if (!own) return
    const [first, second] = own.get()
    const next: [string, string] = which === 0 ? [colour, second] : [first, colour]
    if (kept) own.set(...next)
    else own.preview(...next)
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

  {#each wheels as { colour, on }, which (which)}
    <button
      type="button"
      class="swatch picked"
      class:active={on}
      class:wheel={!on}
      class:open={picking === which}
      title="Another colour"
      aria-label="Another colour"
      aria-expanded={picking === which}
      style:--swatch={on ? colour : undefined}
      onclick={() => (picking = picking === which ? null : which)}
    ></button>
  {/each}
  {#if picking !== null && wheels[picking]}
    {@const which = picking}
    <div class="own">
      <ColourPicker
        colour={wheels[which]?.colour ?? START}
        oninput={(hex: string) => pick(which, hex, false)}
        onchange={(hex: string) => pick(which, hex, true)}
      />
    </div>
  {/if}
</div>

<style>
  .swatches {
    --swatch-size: 24px;
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  :global(.orden-setting-value.is-wrapping) > .swatches {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, var(--swatch-size)));
    justify-content: space-between;
    column-gap: 5px;
    padding: var(--space-1);
  }
  .swatch {
    position: relative;
    width: min(var(--swatch-size), 100%);
    aspect-ratio: 1;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: var(--ring-soft);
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
  .swatch::before,
  .swatch.active::after {
    content: '';
    position: absolute;
    inset: calc(-1 * var(--space-1));
    border-radius: 50%;
  }
  .swatch.active::before,
  .swatch.active::after {
    background: var(--swatch);
  }
  .swatch.active::after {
    inset: 0;
    box-shadow:
      var(--ring-soft),
      0 0 0 2px var(--surface);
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
    contain: inline-size;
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
    gap: var(--space-3);
  }
</style>
