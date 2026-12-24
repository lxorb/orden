<script lang="ts">
  import type { IconNode } from 'lucide'
  import type { Snippet } from 'svelte'
  import { run } from './actions'
  import type { CanvasStore } from './store.svelte'
  import CanvasCatch from './CanvasCatch.svelte'
  import { CanvasColours, CanvasKey, Glyph, tick } from '../../ui-controls/src/api'
  import CanvasPen from './CanvasPen.svelte'
  import CanvasPlace from './CanvasPlace.svelte'
  import CanvasRub from './CanvasRub.svelte'
  import { ABOUT, hinted, MARKS, PEN_ICONS, PEN_NAMES, PLACING, RUBBING, type ToolMark, WORDS } from './glyphs'
  import { DEFAULT_INK, shownInk } from '../../plane/src/api'
  import { type BarRoom, carriedMiddle, type Dock, nearestDock, pens, upright } from './pens.svelte'
  import { holdBottom } from './bottom-room'
  import { fades, frameOf, layer, viewport } from '../../ui-kit/src/api'
  import { type Tool } from './pointer'
  import { shortcuts } from '../../shortcuts/src/api'
  import { tools } from './tools.svelte'

  const {
    store,
    places = true,
    scale,
    onactual,
    onroom,
    sheet,
  }: {
    store: CanvasStore
    places?: boolean
    scale?: number
    onactual?: () => void
    onroom?: (room: BarRoom) => void
    sheet?: { icon: IconNode; title: string; panel: Snippet } | undefined
  } = $props()
  const zoomed = $derived(
    scale !== undefined && onactual && Math.abs(scale - 1) >= 0.005 ? `${String(Math.round(scale * 100))}%` : null,
  )
  const early = $derived(viewport.device === 'phone')
  type Panel = 'pen' | 'rub' | 'catch' | 'put' | 'colour' | 'sheet'
  let open = $state<Panel | null>(null)
  let popAt = $state(0)
  let cluster = $state<HTMLElement>()
  const A_TWITCH = 12
  const nib = $derived(pens.current)
  const drawing = $derived(tools.which === 'draw')
  const putting = $derived(PLACING.find((one) => one.id === tools.which))
  function shut() {
    open = null
  }
  $effect(() => layer(open !== null, shut, () => [cluster]))
  let was = tools.which
  $effect(() => {
    if (tools.which === was) return
    was = tools.which
    open = null
  })
  function anchor(event: Event) {
    const button = event.currentTarget
    const box = cluster?.getBoundingClientRect()
    if (!(button instanceof HTMLElement) || !box) return
    const own = button.getBoundingClientRect()
    popAt = upright(pens.held.dock) ? own.top + own.height / 2 - box.top : own.left + own.width / 2 - box.left
  }
  function toggle(panel: Panel, event: Event) {
    anchor(event)
    open = open === panel ? null : panel
  }
  function panelFor(tool: Tool): Panel | null {
    if (tool === 'erase') return 'rub'
    if (tool === 'lasso') return 'catch'
    return null
  }
  function pressTool(mark: ToolMark, event: Event) {
    const panel = panelFor(mark.id)
    if (tools.which === mark.id && panel) {
      toggle(panel, event)
      return
    }
    open = null
    tools.choose(mark.id)
  }
  function pressPen(index: number, event: Event) {
    if (drawing && pens.held.at === index) {
      toggle('pen', event)
      return
    }
    open = null
    tools.pickPen(index)
  }
  interface Grab {
    id: number
    x: number
    y: number
    middle: { x: number; y: number }
    long: number
    byGrip: boolean
    carried: { x: number; y: number; landing: Dock } | null
  }
  let grab = $state.raw<Grab | null>(null)
  const carried = $derived(grab?.carried)
  function onDown(event: PointerEvent) {
    event.stopPropagation()
    const on = event.target
    if (grab || !cluster || !bar || !(on instanceof Element) || !bar.contains(on) || on.closest('button')) return
    const box = bar.getBoundingClientRect()
    grab = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      middle: { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      long: longOf(bar),
      byGrip: on.closest('.grip') !== null,
      carried: null,
    }
    cluster.setPointerCapture(event.pointerId)
  }
  function longOf(shown: HTMLElement): number {
    const row = shown.querySelector('.scroller')
    if (standing) return shown.offsetHeight + (row ? row.scrollHeight - row.clientHeight : 0)
    return shown.offsetWidth + (row ? row.scrollWidth - row.clientWidth : 0)
  }
  function onMove(event: PointerEvent) {
    event.stopPropagation()
    if (grab?.id !== event.pointerId) return
    if (event.buttons === 0) {
      if (cluster?.hasPointerCapture(event.pointerId)) cluster.releasePointerCapture(event.pointerId)
      letGo()
      return
    }
    const by = { x: event.clientX - grab.x, y: event.clientY - grab.y }
    if (!grab.carried && Math.hypot(by.x, by.y) < A_TWITCH) return
    open = null
    const { left, top, width, height } = frameOf(cluster)
    const at = {
      x: carriedMiddle(event.clientX - left, grab.x - left, grab.middle.x - left, width),
      y: carriedMiddle(event.clientY - top, grab.y - top, grab.middle.y - top, height),
    }
    grab = { ...grab, carried: { ...by, landing: nearestDock(at, width, height) } }
  }
  function onUp(event: PointerEvent) {
    event.stopPropagation()
    if (grab?.id !== event.pointerId) return
    if (grab.carried) {
      tick()
      pens.keep({ dock: grab.carried.landing })
    } else if (grab.byGrip) {
      tick()
      open = null
      pens.keep({ shut: true })
    }
    letGo()
  }
  function letGo() {
    grab = null
  }
  const standing = $derived(upright(pens.held.dock))
  let bar = $state<HTMLElement>()
  $effect(() => {
    const shown = bar
    const { dock } = pens.held
    if (typeof ResizeObserver === 'undefined') return
    if (!shown) {
      onroom?.({ dock, thick: 0 })
      return
    }
    const bottom = dock === 'bottom' ? holdBottom() : null
    const watcher = new ResizeObserver(([seen]) => {
      const size = seen?.borderBoxSize[0]
      const thick = (upright(dock) ? size?.inlineSize : size?.blockSize) ?? 0
      bottom?.take(thick)
      onroom?.({ dock, thick })
    })
    watcher.observe(shown)
    return () => {
      watcher.disconnect()
      bottom?.leave()
    }
  })
  const undoTip = shortcuts.tip('Undo', 'edit.undo')
  const redoTip = shortcuts.tip('Redo', 'edit.redo')
</script>

{#if grab && carried}
  <div class="cluster {carried.landing}" class:standing={upright(carried.landing)} aria-hidden="true">
    <div class="bar landing" style:--long="{grab.long}px"></div>
  </div>
{/if}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="cluster {pens.held.dock}"
  class:standing
  class:carrying={carried}
  style:translate={carried ? `${carried.x}px ${carried.y}px` : undefined}
  bind:this={cluster}
  onpointerdown={onDown}
  onpointermove={onMove}
  onpointerup={onUp}
  onpointercancel={letGo}
  ondblclick={(event) => event.stopPropagation()}
  oncontextmenu={(event) => event.stopPropagation()}
>
  {#if pens.held.shut}
    <CanvasKey
      kind="bar"
      look="tab"
      name="The pens"
      icon={PEN_ICONS[nib.tool]}
      onpress={() => pens.keep({ shut: false })}
    />
  {:else}
    {#if open}
      <div class="orden-layer panel" style:--pop="{popAt}px">
        {#if open === 'pen'}
          <CanvasPen {nib} />
        {:else if open === 'rub'}
          <CanvasRub onerase={() => run.eraseAll(store)} />
        {:else if open === 'catch'}
          <CanvasCatch />
        {:else if open === 'put'}
          <CanvasPlace
            onchoose={(tool: Tool) => {
              tools.choose(tool)
              shut()
            }}
          />
        {:else if open === 'sheet' && sheet}
          {@render sheet.panel()}
        {:else}
          <CanvasColours
            colour={nib.colour === DEFAULT_INK ? null : nib.colour}
            recent={pens.held.recent}
            bare={{ css: 'var(--text-strong)', title: 'The ink of the page' }}
            oncolour={(colour: string | null) => pens.set({ colour: colour ?? DEFAULT_INK })}
          />
        {/if}
      </div>
    {/if}

    <div class="bar" bind:this={bar}>
      <span class="grip" class:grabbed={grab !== null} role="separator" aria-label="Move the bar" title="Move the bar">
        <Glyph node={MARKS.grip} />
      </span>

      <div class="scroller" {@attach fades(standing)}>
        {#snippet arrows()}
          <CanvasKey
            kind="bar"
            name="Undo"
            icon={MARKS.undo}
            hint={undoTip}
            disabled={!store.canUndo}
            onpress={() => store.undo()}
          />
          <CanvasKey
            kind="bar"
            name="Redo"
            icon={MARKS.redo}
            hint={redoTip}
            disabled={!store.canRedo}
            onpress={() => store.redo()}
          />
        {/snippet}

        {#if early}
          {@render arrows()}
          <span class="split"></span>
        {/if}

        {#snippet holding(mark: ToolMark)}
          <CanvasKey
            kind="bar"
            look={tools.which === mark.id && panelFor(mark.id) ? 'deeper' : ''}
            name={mark.title}
            icon={mark.icon}
            hint={hinted(mark)}
            on={tools.which === mark.id}
            onpress={(event: MouseEvent) => pressTool(mark, event)}
          />
        {/snippet}

        {#each ABOUT as one (one.id)}
          {@render holding(one)}
        {/each}

        <span class="split"></span>

        {#each pens.held.pens as one, index (index)}
          {@const out = drawing && pens.held.at === index}
          <CanvasKey
            kind="bar"
            look={out ? 'pen deeper' : 'pen'}
            name={PEN_NAMES[one.tool]}
            icon={PEN_ICONS[one.tool]}
            ink={shownInk(one.colour)}
            hint={shortcuts.tip(PEN_NAMES[one.tool], out ? 'canvas.tool.draw' : null)}
            on={out}
            onpress={(event: MouseEvent) => pressPen(index, event)}
          />
        {/each}

        {#each RUBBING as one (one.id)}
          {@render holding(one)}
        {/each}

        <span class="split"></span>

        {@render holding(WORDS)}

        {#if sheet}
          <CanvasKey
            kind="bar"
            name={sheet.title}
            icon={sheet.icon}
            hint={shortcuts.tip(sheet.title)}
            on={open === 'sheet'}
            onpress={(event: MouseEvent) => toggle('sheet', event)}
          />
        {/if}

        {#if places}
          <CanvasKey
            kind="bar"
            look={putting ? 'deeper' : ''}
            name={putting?.title ?? 'Add'}
            icon={putting?.icon ?? MARKS.put}
            hint={hinted(putting ?? { title: 'Add', key: null })}
            on={open === 'put' || putting !== undefined}
            pressed={open === 'put'}
            onpress={(event: MouseEvent) => toggle('put', event)}
          />
        {/if}

        <CanvasKey
          kind="bar"
          look="swatch"
          name="Colour"
          ink={shownInk(nib.colour)}
          on={open === 'colour'}
          onpress={(event: MouseEvent) => toggle('colour', event)}
        />

        {#if !early}
          <span class="split"></span>
          {@render arrows()}
        {/if}

        {#if zoomed}
          <CanvasKey kind="bar" look="actual" name="Actual size" text={zoomed} onpress={() => onactual?.()} />
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .cluster {
    position: absolute;
    left: var(--space-2);
    right: var(--space-2);
    bottom: 0;
    z-index: var(--z-tools);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    animation: rise var(--dur-stage) var(--ease-out);
    pointer-events: none;
  }
  .cluster > :global(*) {
    pointer-events: auto;
  }
  .cluster.top {
    bottom: auto;
    top: 0;
    inset-inline: var(--space-2) calc(var(--space-2) + var(--head-room));
    flex-direction: column-reverse;
    animation: fall var(--dur-stage) var(--ease-out);
  }
  .cluster.left,
  .cluster.right {
    left: auto;
    right: auto;
    top: calc(var(--space-2) + var(--inset-top));
    bottom: calc(var(--space-2) + var(--inset-bottom));
    justify-content: center;
    animation: none;
  }
  .cluster.left {
    left: 0;
    flex-direction: row-reverse;
  }
  .cluster.right {
    right: 0;
    flex-direction: row;
  }
  .cluster {
    transition: translate var(--dur-slow) var(--ease-spring);
  }
  .cluster.carrying {
    transition: none;
    cursor: grabbing;
  }
  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 10px;
    }
  }
  @keyframes fall {
    from {
      opacity: 0;
      translate: 0 -10px;
    }
  }
  .bar {
    box-sizing: border-box;
    max-width: 100%;
    display: flex;
    align-items: stretch;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-1) calc(var(--space-1) + var(--inset-bottom));
    background: var(--surface-3);
    border: 1px solid var(--line-strong);
    border-bottom: none;
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    box-shadow: var(--shadow-sm);
  }
  .cluster.top .bar {
    padding: calc(var(--space-1) + var(--inset-top)) var(--space-1) var(--space-1);
    border: 1px solid var(--line-strong);
    border-top: none;
    border-radius: 0 0 var(--radius-md) var(--radius-md);
  }
  .cluster.left .bar {
    padding: var(--space-1) var(--space-1) var(--space-1) calc(var(--space-1) + var(--inset-left, 0px));
    border: 1px solid var(--line-strong);
    border-left: none;
    border-radius: 0 var(--radius-md) var(--radius-md) 0;
  }
  .cluster.right .bar {
    padding: var(--space-1) calc(var(--space-1) + var(--inset-right, 0px)) var(--space-1) var(--space-1);
    border: 1px solid var(--line-strong);
    border-right: none;
    border-radius: var(--radius-md) 0 0 var(--radius-md);
  }
  .cluster.standing .bar {
    flex-direction: column;
    max-width: none;
    max-height: 100%;
  }
  .cluster .bar.landing {
    width: var(--long);
    background: var(--accent-soft);
    border-color: var(--accent-line);
    box-shadow: none;
    pointer-events: none;
  }
  .cluster.standing .bar.landing {
    width: auto;
    height: var(--long);
  }
  .landing::before {
    content: '';
    width: 32px;
    height: 32px;
  }
  :global([data-touch]) .landing::before {
    width: var(--touch-target);
    height: var(--touch-target);
  }
  .cluster.standing .scroller {
    flex-direction: column;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-y: contain;
  }
  .cluster.standing .split {
    width: 20px;
    height: 1px;
    margin: var(--space-1) 0;
  }
  .cluster.standing .grip {
    width: auto;
    height: 22px;
  }
  .cluster.standing .grip :global(svg) {
    rotate: 90deg;
  }
  .cluster.standing .panel {
    align-self: flex-start;
    width: min(21rem, 60vw);
    margin-left: 0;
    margin-top: clamp(0px, calc(var(--pop) - 6rem), max(0px, calc(100% - 12rem)));
  }
  :global([data-touch]) .cluster.standing .grip {
    width: auto;
    height: 30px;
  }
  .scroller {
    flex: 0 1 auto;
    min-width: 0;
    display: flex;
    align-items: stretch;
    gap: 1px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .scroller::-webkit-scrollbar {
    display: none;
  }
  .split {
    flex: none;
    width: 1px;
    align-self: center;
    height: 20px;
    margin: 0 var(--space-1);
    background: var(--line-strong);
  }
  .grip {
    flex: none;
    display: grid;
    place-items: center;
    width: 22px;
    align-self: stretch;
    border-radius: var(--radius-md);
    color: var(--muted);
    touch-action: none;
    transition: background-color var(--dur-instant) var(--ease-out);
  }
  .grip.grabbed {
    background-color: var(--accent-soft);
    color: var(--accent);
  }
  .cluster > :global(.tab) {
    align-self: flex-start;
    margin-left: var(--space-5);
    padding-bottom: var(--inset-bottom);
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    background: var(--surface-3);
    border: 1px solid var(--line-strong);
    border-bottom: none;
    box-shadow: var(--shadow-md);
  }
  .cluster.top > :global(.tab) {
    padding: var(--inset-top) 0 0;
    border-radius: 0 0 var(--radius-md) var(--radius-md);
    border-bottom: 1px solid var(--line-strong);
    border-top: none;
  }
  .cluster.standing > :global(.tab) {
    margin-left: 0;
    margin-top: var(--space-5);
    padding: 0;
    min-width: 32px;
    min-height: 58px;
    border: 1px solid var(--line-strong);
  }
  .cluster.left > :global(.tab) {
    border-left: none;
    border-radius: 0 var(--radius-md) var(--radius-md) 0;
  }
  .cluster.right > :global(.tab) {
    border-right: none;
    border-radius: var(--radius-md) 0 0 var(--radius-md);
  }
  .panel {
    box-sizing: border-box;
    align-self: flex-start;
    width: min(21rem, 100%);
    margin-left: clamp(0px, calc(var(--pop) - 10.5rem), calc(100% - 21rem));
    padding: var(--space-2);
    animation: lift var(--dur-fast) var(--ease-out);
  }
  @keyframes lift {
    from {
      opacity: 0;
      translate: 0 6px;
    }
  }
  .cluster.top .panel {
    animation-name: sink;
  }
  @keyframes sink {
    from {
      opacity: 0;
      translate: 0 -6px;
    }
  }
  :global([data-touch]) .grip {
    --mark: var(--touch-icon);
    width: 30px;
  }
</style>
