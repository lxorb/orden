<script lang="ts">
  import TextAlignCenter from 'lucide/dist/esm/icons/text-align-center.mjs'
  import TextAlignEnd from 'lucide/dist/esm/icons/text-align-end.mjs'
  import TextAlignStart from 'lucide/dist/esm/icons/text-align-start.mjs'
  import { flushSync } from 'svelte'
  import { CanvasColours, CanvasKey } from '../../ui-controls/src/api'
  import CanvasDial from './CanvasDial.svelte'
  import { freshId } from '@orden/markdown/canvas'
  import { run } from './actions'
  import { MARKS } from './glyphs'
  import { shownColour, sized, type TextNode, type WordsChange, wordsChanged, wordsLook } from '../../plane/src/api'
  import { views } from '../../panes/src/api'
  import { nameFor, runEntry, shortcuts } from '../../shortcuts/src/api'
  import { drawnWidth, LEAST_WIDTH, MOST_WIDTH, pens, shownWidth } from './pens.svelte'
  import type { CanvasStore } from './store.svelte'
  import { keepFocus, layer, viewport } from '../../ui-kit/src/api'

  const {
    store,
    text,
    at,
    below,
    colour,
    grouping = null,
    oncolour,
    ondelete,
    onmore,
  }: {
    store: CanvasStore
    text: TextNode | null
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
  let colouring = $state(false)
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
  const aligned = $derived(ALIGNS.findIndex((one) => one.align === words?.align))
  const FORMATS = [
    { id: 'format.bold', icon: MARKS.bold },
    { id: 'format.italic', icon: MARKS.italic },
    { id: 'paragraph.bullet-list', icon: MARKS.list },
  ]
  function format(id: string, { id: node }: TextNode) {
    const picked = store.editing === null
    if (picked) {
      store.editing = node
      flushSync()
    }
    const view = views.writing
    if (!view || store.editing !== node) return
    if (picked) view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
    runEntry(id, { view, palette: () => undefined, fullscreen: () => undefined }, 'button')
  }
  let opened = freshId()
  let over = $state<HTMLElement>()
  function shut() {
    colouring = false
  }
  $effect(() => layer(colouring, shut, () => [over]))
</script>

<div class="lane" style:top="{at.y}px">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="over"
    class:below
    bind:this={over}
    style:--at="{at.x}px"
    onmousedown={(event) => !(event.target instanceof HTMLInputElement) && keepFocus(event)}
    onpointerdown={(event) => event.stopPropagation()}
    onpointermove={(event) => event.stopPropagation()}
    onpointerup={(event) => event.stopPropagation()}
    ondblclick={(event) => event.stopPropagation()}
  >
    {#if colouring}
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
    {/if}

    <div class="bar">
      <CanvasKey
        kind="over"
        look={colour === null && !text ? 'swatch bare' : 'swatch'}
        name="Colour"
        ink={shownColour(colour ?? undefined) ?? (text ? 'var(--text)' : 'transparent')}
        on={colouring}
        onpress={() => {
          colouring = !colouring
          opened = freshId()
        }}
      />

      {#if words}
        <span class="split"></span>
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
        <span class="split"></span>
        <CanvasKey
          kind="over"
          name={ALIGNS[aligned]?.label ?? ''}
          icon={ALIGNS[aligned]?.icon ?? TextAlignStart}
          onpress={() => onwords({ align: ALIGNS[(aligned + 1) % ALIGNS.length]?.align ?? null })}
        />
      {/if}

      {#if text && !viewport.touch}
        {#each FORMATS as { id, icon } (id)}
          <CanvasKey
            kind="over"
            name={nameFor(id)}
            {icon}
            hint={shortcuts.tip(nameFor(id), id)}
            onpress={() => format(id, text)}
          />
        {/each}
      {/if}

      {#if store.editing === null}
        {#if words}
          <span class="split"></span>
        {/if}

        {#if !text || !viewport.touch}
          <CanvasKey kind="over" name="Duplicate" icon={MARKS.copy} onpress={() => run.duplicate(store)} />
        {/if}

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
      {/if}
    </div>
  </div>
</div>

<style>
  .lane {
    position: absolute;
    z-index: var(--z-bars);
    inset-inline: var(--space-2);
    container-type: inline-size;
  }
  .over {
    --left: clamp(0px, calc(var(--at) - var(--space-2) - 50%), calc(100cqw - 100%));
    position: absolute;
    left: 0;
    top: 0;
    width: max-content;
    max-width: 100cqw;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    translate: var(--left) calc(-100% - var(--space-2));
    animation: arrive var(--dur-fast) var(--ease-out);
  }
  .over.below {
    flex-direction: column-reverse;
    translate: var(--left) var(--space-2);
  }
  @keyframes arrive {
    from {
      opacity: 0;
      scale: 0.96;
    }
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 1px;
    box-sizing: border-box;
    max-width: 100%;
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
  .split {
    width: 1px;
    height: 20px;
    margin-inline: 3px;
    background: var(--line-strong);
  }
</style>
