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
  import type { BarPlace } from './stage.svelte'
  import type { CanvasStore } from './store.svelte'
  import { keepFocus, layer, viewport } from '../../ui-kit/src/api'

  const {
    store,
    text,
    at,
    lean,
    below,
    up,
    colour,
    grouping = null,
    oncolour,
    ondelete,
    onmore,
  }: BarPlace & {
    store: CanvasStore
    text: TextNode | null
    colour: string | null
    grouping?: 'group' | 'ungroup' | null
    oncolour: (colour: string | null, during: string) => void
    ondelete: () => void
    onmore: (event: MouseEvent) => void
  } = $props()
  const words = $derived(wordsLook(store.canvas, store.picked))
  const line = $derived(store.pickedInk[0])
  const onwords = (change: WordsChange, during?: string) =>
    store.edit((canvas) => wordsChanged(canvas, store.picked, change), during)
  let panel = $state<'colour' | 'size' | null>(null)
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
    panel = null
  }
  function toggle(asked: typeof panel) {
    panel = panel === asked ? null : asked
    opened = freshId()
  }
  $effect(() => layer('app', panel !== null, shut, () => [over]))
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="over"
  class:below
  class:up
  bind:this={over}
  style:top="{at.y}px"
  style:--at="{at.x}px"
  style:--lean={lean}
  onmousedown={(event) => !(event.target instanceof HTMLInputElement) && keepFocus(event)}
  onpointerdown={(event) => event.stopPropagation()}
  onpointermove={(event) => event.stopPropagation()}
  onpointerup={(event) => event.stopPropagation()}
  ondblclick={(event) => event.stopPropagation()}
>
  {#if panel === 'colour'}
    <div class="panel">
      <CanvasColours {colour} recent={pens.held.recent} oncolour={(next: string | null) => oncolour(next, opened)} />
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
  {:else if panel === 'size'}
    <div class="panel sizes">
      {#each SIZES as one (one.name)}
        <CanvasKey
          kind="over"
          look="size"
          name={one.name}
          text={one.name}
          on={words?.size === one.size}
          onpress={() => onwords({ size: one.size }, opened)}
        />
      {/each}
    </div>
  {/if}

  <div class="bar">
    <CanvasKey
      kind="over"
      look={colour === null && !text ? 'swatch bare' : 'swatch'}
      name="Colour"
      ink={shownColour(colour ?? undefined) ?? (text ? 'var(--text)' : 'transparent')}
      onpress={() => toggle('colour')}
    />

    {#if words}
      <CanvasKey
        kind="over"
        look="size deeper"
        name="Size"
        text={SIZES.find((one) => one.size === words.size)?.name ?? String(Math.round(words.size))}
        onpress={() => toggle('size')}
      />
      <CanvasKey
        kind="over"
        name={ALIGNS[aligned]?.label ?? ''}
        icon={ALIGNS[aligned]?.icon ?? TextAlignStart}
        onpress={() => onwords({ align: ALIGNS[(aligned + 1) % ALIGNS.length]?.align ?? null })}
      />
    {/if}

    {#if text && !viewport.touch}
      <span class="split"></span>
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

<style>
  .over {
    position: absolute;
    z-index: var(--z-tools);
    inset-inline: var(--space-2);
    container-type: inline-size;
    display: flex;
    pointer-events: none;
    translate: 0 calc(-100% - var(--space-2));
    transform-origin: calc(var(--at) - var(--space-2)) 100%;
    animation: arrive var(--dur-fast) var(--ease-out);
  }
  .over.below {
    translate: 0 var(--space-2);
    transform-origin: calc(var(--at) - var(--space-2)) 0;
  }
  .over > * {
    pointer-events: auto;
    translate: clamp(0px, calc(var(--at) - var(--space-2) - var(--lean) * 100%), calc(100cqw - 100%));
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
    position: absolute;
    top: calc(100% + var(--space-1));
    left: 0;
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
  .up .panel {
    top: auto;
    bottom: calc(100% + var(--space-1));
  }
  .sizes {
    flex-direction: row;
    gap: 1px;
    padding: var(--space-1);
  }
  .split {
    width: 1px;
    height: 20px;
    margin-inline: 3px;
    background: var(--line-strong);
  }
</style>
