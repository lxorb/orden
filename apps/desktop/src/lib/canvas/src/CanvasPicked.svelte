<script lang="ts">
  import TextAlignCenter from 'lucide/dist/esm/icons/text-align-center.mjs'
  import TextAlignEnd from 'lucide/dist/esm/icons/text-align-end.mjs'
  import TextAlignStart from 'lucide/dist/esm/icons/text-align-start.mjs'
  import ALargeSmall from 'lucide/dist/esm/icons/a-large-small.mjs'
  import { CanvasColours, CanvasKey } from '../../ui-controls/src/api'
  import CanvasDial from './CanvasDial.svelte'
  import { freshId } from '@orden/markdown/canvas'
  import { run } from './actions'
  import { MARKS } from './glyphs'
  import { shownColour, sized, type WordsChange, wordsChanged, wordsLook } from '../../plane/src/api'
  import { drawnWidth, LEAST_WIDTH, MOST_WIDTH, pens, shownWidth } from './pens.svelte'
  import type { CanvasStore } from './store.svelte'
  import { layer } from '../../ui-kit/src/api'

  const {
    store,
    at,
    below,
    colour,
    grouping = null,
    oncolour,
    ondelete,
    onmore,
  }: {
    store: CanvasStore
    at: { x: number; y: number }
    below: boolean
    colour: string | null
    grouping?: 'group' | 'ungroup' | null
    oncolour: (colour: string | null) => void
    ondelete: () => void
    onmore: (event: MouseEvent) => void
  } = $props()
  const words = $derived(wordsLook(store.canvas, store.picked))
  const line = $derived(store.canvas.ink.find((stroke) => store.isPicked(stroke.id)))
  const onwords = (change: WordsChange) => store.edit((canvas) => wordsChanged(canvas, store.picked, change))
  let panel = $state<'colour' | 'words' | null>(null)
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
  let opened = freshId()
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
  function shut() {
    panel = null
  }
  function toggle(which: 'colour' | 'words') {
    panel = panel === which ? null : which
  }
  $effect(() => {
    if (!words && panel === 'words') shut()
  })
  $effect(() => layer(panel !== null, shut, () => [over]))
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
  {#if panel === 'colour'}
    <div class="panel">
      <CanvasColours
        {colour}
        recent={pens.held.recent}
        oncolour={(next: string | null) => {
          shut()
          oncolour(next)
        }}
      />
      {#if line}
        {@const size = shownWidth(line.size, store.camera.scale)}
        <CanvasDial
          value={size}
          least={LEAST_WIDTH}
          most={MOST_WIDTH}
          step={0.5}
          label="Width"
          reading={String(size)}
          onvalue={(next: number) =>
            store.edit((canvas) => sized(canvas, store.picked, drawnWidth(next, store.camera.scale)), opened)}
        />
      {/if}
    </div>
  {:else if panel === 'words' && words}
    <div class="panel styles">
      <div class="row" role="group" aria-label="Text size">
        {#each SIZES as one (one.name)}
          <CanvasKey
            kind="over"
            look="size"
            name={one.name}
            text={one.name}
            on={words.size === one.size}
            onpress={() => onwords({ size: one.size })}
          />
        {/each}
      </div>
      <div class="row" role="group" aria-label="Text alignment">
        {#each ALIGNS as one (one.label)}
          <CanvasKey
            kind="over"
            name={one.label}
            icon={one.icon}
            on={words.align === one.align}
            onpress={() => onwords({ align: one.align })}
          />
        {/each}
      </div>
    </div>
  {/if}

  <div class="bar">
    <CanvasKey
      kind="over"
      look={colour === null ? 'swatch bare' : 'swatch'}
      name="Colour"
      ink={shownColour(colour ?? undefined) ?? 'transparent'}
      on={panel === 'colour'}
      onpress={() => {
        toggle('colour')
        opened = freshId()
      }}
    />

    {#if words}
      <CanvasKey
        kind="over"
        name="Text style"
        icon={ALargeSmall}
        on={panel === 'words'}
        onpress={() => toggle('words')}
      />
    {/if}

    <CanvasKey kind="over" name="Duplicate" icon={MARKS.copy} onpress={() => run.duplicate(store)} />

    {#if grouping}
      <CanvasKey
        kind="over"
        name={grouping === 'group' ? 'Group' : 'Ungroup'}
        icon={MARKS[grouping]}
        onpress={() => run[grouping](store)}
      />
    {/if}

    <CanvasKey kind="over" look="gone" name="Delete" icon={MARKS.bin} onpress={ondelete} />

    <CanvasKey
      kind="over"
      name="More"
      icon={MARKS.rest}
      onpress={(event: MouseEvent) => {
        shut()
        event.stopPropagation()
        onmore(event)
      }}
    />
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
</style>
