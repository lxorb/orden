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

<div
  class="orden-dots swatches"
  role="group"
  aria-label={label}
  style:--many={options.length + wheels.length}
  onpointerleave={() => onpoint?.(null)}
>
  {#each options as one (one.value)}
    <button
      type="button"
      class="orden-dot swatch"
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
      class="orden-dot swatch picked"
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
</div>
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

<style>
  :global(:root:not([data-touch]) .orden-setting-value.is-wrapping) > .swatches {
    margin-inline-start: auto;
  }
  .swatch {
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: var(--ring-soft);
  }
  .swatch.active {
    background: none;
  }
  .swatch.active::before,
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
    max-width: 280px;
    margin-block-start: var(--space-2);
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
    --size: var(--touch-target);
  }
</style>
