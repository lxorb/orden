<script lang="ts">
  import TextAlignCenter from 'lucide/dist/esm/icons/text-align-center.mjs'
  import TextAlignEnd from 'lucide/dist/esm/icons/text-align-end.mjs'
  import TextAlignStart from 'lucide/dist/esm/icons/text-align-start.mjs'
  import ALargeSmall from 'lucide/dist/esm/icons/a-large-small.mjs'
  import { CanvasColours, Glyph, tick } from '../../ui-controls/src/api'
  import CanvasDial from './CanvasDial.svelte'
  import { freshId, type TextAlign } from '@orden/markdown/canvas'
  import { MARKS } from './glyphs'
  import { shownColour, type WordsChange } from '../../plane/src/api'
  import { LEAST_WIDTH, MOST_WIDTH } from './pens.svelte'
  import { overlays } from '../../ui-kit/src/api'

  const {
    at,
    below,
    colour,
    size,
    words,
    recent,
    grouping,
    oncolour,
    onsize,
    onwords,
    onduplicate,
    ondelete,
    ongroup,
    onmore,
  }: {
    at: { x: number; y: number }
    below: boolean
    colour: string | null
    size: number | undefined
    words: { size: number; align: TextAlign | null } | null
    recent: readonly string[]
    grouping: 'group' | 'ungroup' | null
    oncolour: (colour: string | null) => void
    onsize: (size: number, run: string) => void
    onwords: (change: WordsChange) => void
    onduplicate: () => void
    ondelete: () => void
    ongroup: () => void
    onmore: (event: MouseEvent) => void
  } = $props()
  let colouring = $state(false)
  let styling = $state(false)
  const SIZES = [
    { name: 'S', size: 13 },
    { name: 'M', size: 16 },
    { name: 'L', size: 24 },
    { name: 'XL', size: 36 },
  ]
  const ALIGNS = [
    { align: null, label: 'Left', icon: TextAlignStart },
    { align: 'center', label: 'Centre', icon: TextAlignCenter },
    { align: 'right', label: 'Right', icon: TextAlignEnd },
  ] as const
  let run = freshId()
  let over = $state<HTMLElement>()
  let wide = $state(0)
  let room = $state(0)
  const MARGIN = 8
  const left = $derived.by(() => {
    if (!wide || !room) return at.x
    if (room < wide + 2 * MARGIN) return room / 2
    return Math.min(Math.max(at.x, wide / 2 + MARGIN), room - wide / 2 - MARGIN)
  })
  $effect(() => {
    const bar = over
    const plane = bar?.parentElement
    if (!bar || !plane || typeof ResizeObserver === 'undefined') return
    const watcher = new ResizeObserver((entries) => {
      for (const one of entries) {
        const size = one.borderBoxSize[0]?.inlineSize ?? one.contentRect.width
        if (one.target === bar) wide = size
        else room = one.contentBoxSize[0]?.inlineSize ?? one.contentRect.width
      }
    })
    watcher.observe(bar)
    watcher.observe(plane)
    return () => watcher.disconnect()
  })
  function pick(next: string | null) {
    colouring = false
    oncolour(next)
  }
  $effect(() => {
    if (!words) styling = false
  })
  $effect(() =>
    colouring || styling
      ? overlays.show(
          () => {
            colouring = false
            styling = false
          },
          () => [over],
        )
      : undefined,
  )
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="over"
  class:below
  bind:this={over}
  style:left="{left}px"
  style:top="{at.y}px"
  onpointerdown={(event) => event.stopPropagation()}
  onpointermove={(event) => event.stopPropagation()}
  onpointerup={(event) => event.stopPropagation()}
  ondblclick={(event) => event.stopPropagation()}
>
  {#if colouring}
    <div class="panel">
      <CanvasColours {colour} {recent} oncolour={pick} />
      {#if size !== undefined}
        <CanvasDial
          value={size}
          least={LEAST_WIDTH}
          most={MOST_WIDTH}
          step={0.5}
          label="Width"
          reading={String(size)}
          onvalue={(next: number) => onsize(next, run)}
        />
      {/if}
    </div>
  {:else if styling && words}
    <div class="panel styles">
      <div class="row" role="group" aria-label="Text size">
        {#each SIZES as one (one.name)}
          <button
            type="button"
            class="size"
            class:on={words.size === one.size}
            aria-pressed={words.size === one.size}
            title={one.name}
            onclick={() => {
              tick()
              onwords({ size: one.size })
            }}>{one.name}</button
          >
        {/each}
      </div>
      <div class="row" role="group" aria-label="Text alignment">
        {#each ALIGNS as one (one.label)}
          <button
            type="button"
            class:on={words.align === one.align}
            aria-pressed={words.align === one.align}
            title={one.label}
            aria-label={one.label}
            onclick={() => {
              tick()
              onwords({ align: one.align })
            }}
          >
            <Glyph node={one.icon} />
          </button>
        {/each}
      </div>
    </div>
  {/if}

  <div class="bar">
    <button
      type="button"
      class="swatch"
      class:on={colouring}
      class:bare={colour === null}
      title="Colour"
      aria-label="Colour"
      aria-pressed={colouring}
      style:--dot={shownColour(colour ?? undefined) ?? 'transparent'}
      onclick={() => {
        tick()
        colouring = !colouring
        styling = false
        run = freshId()
      }}
    ></button>

    {#if words}
      <button
        type="button"
        class:on={styling}
        title="Text style"
        aria-label="Text style"
        aria-pressed={styling}
        onclick={() => {
          tick()
          styling = !styling
          colouring = false
        }}
      >
        <Glyph node={ALargeSmall} />
      </button>
    {/if}

    <button
      type="button"
      title="Duplicate"
      aria-label="Duplicate"
      onclick={() => {
        tick()
        onduplicate()
      }}
    >
      <Glyph node={MARKS.copy} />
    </button>

    {#if grouping}
      <button
        type="button"
        title={grouping === 'group' ? 'Group' : 'Ungroup'}
        aria-label={grouping === 'group' ? 'Group' : 'Ungroup'}
        onclick={() => {
          tick()
          ongroup()
        }}
      >
        <Glyph node={grouping === 'group' ? MARKS.group : MARKS.ungroup} />
      </button>
    {/if}

    <button
      type="button"
      class="gone"
      title="Delete"
      aria-label="Delete"
      onclick={() => {
        tick()
        ondelete()
      }}
    >
      <Glyph node={MARKS.bin} />
    </button>

    <button
      type="button"
      title="More"
      aria-label="More"
      onclick={(event) => {
        tick()
        colouring = false
        styling = false
        event.stopPropagation()
        onmore(event)
      }}
    >
      <Glyph node={MARKS.rest} />
    </button>
  </div>
</div>

<style>
  .over {
    position: absolute;
    z-index: var(--z-bars);
    width: max-content;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    translate: -50% calc(-100% - var(--space-2));
    animation: arrive var(--dur-fast) var(--ease-out);
  }
  .over.below {
    flex-direction: column-reverse;
    translate: -50% var(--space-2);
  }
  @keyframes arrive {
    from {
      opacity: 0;
      scale: 0.96;
    }
  }
  .bar {
    display: flex;
    align-items: stretch;
    gap: 1px;
    padding: var(--space-1);
    background: var(--surface-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-md);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    box-sizing: border-box;
    max-width: 21rem;
    padding: var(--space-2);
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
  }
  .styles .row {
    display: flex;
    gap: 1px;
  }
  .size {
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
  }
  button {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 32px;
    min-height: 32px;
    padding: 0;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted-strong);
    cursor: default;
    transition:
      background var(--dur-instant) var(--ease-out),
      color var(--dur-instant) var(--ease-out);
  }
  button:active {
    background: var(--press);
  }
  button.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .gone {
    color: var(--danger);
  }
  .gone:active {
    background: var(--danger-soft);
  }
  .swatch::after {
    content: '';
    display: block;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--dot);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 28%, transparent);
  }
  .swatch.bare::after {
    box-shadow: inset 0 0 0 2px var(--muted);
  }
  :global([data-touch]) button {
    --mark: var(--touch-icon);
    min-width: var(--touch-target);
    min-height: var(--touch-target);
  }
  :global([data-touch]) .swatch::after {
    width: var(--touch-icon);
    height: var(--touch-icon);
  }
</style>
