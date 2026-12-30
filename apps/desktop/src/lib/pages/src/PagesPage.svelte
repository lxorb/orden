<script lang="ts">
  import type { Into } from '@orden/contracts'
  import { type PageNode, rulingStep } from '@orden/markdown/canvas'
  import { arriving, boxStyle, partStyle, type Rows, ShownPaper } from '../../canvas/src/api'
  import { type Box, boxOf, overlaps, type Palette, sideBySide } from '../../plane/src/api'
  import PagesThumb from './PagesThumb.svelte'
  import { rulingStyle } from './ruling'
  import {
    boxOf as quadBox,
    COLOURS,
    type Highlight,
    linksOf,
    type PaperAt,
    paperEdition,
    type PaperLink,
    type PaperView,
    placesOnPaper,
    spansOver,
    toViewport,
    viewOf,
    type Words,
    wordsInto,
    wordsOfRuns,
  } from '../../pdf/src/api'
  import type { PageHit } from './page-hits'
  import type { PagesStore } from './store.svelte'
  import { pixelRatio } from '../../ui-controls/src/api'

  const {
    page,
    number,
    unit,
    store,
    palette,
    note,
    root,
    near,
    rough,
    inked,
    seen = null,
    still = true,
    marks = [],
    selectable = false,
    following = false,
    term = '',
    marking = true,
    current = null,
    onfound,
  }: {
    page: PageNode
    number: number
    unit: number
    store: PagesStore
    palette: Palette
    note: Into
    root: string | null
    near: boolean
    rough: boolean
    inked: Rows | null
    seen?: Box | null
    still?: boolean
    marks?: readonly Highlight[]
    selectable?: boolean
    following?: boolean
    term?: string
    marking?: boolean
    current?: PageHit | null
    onfound?: (hit: PageHit, box: Box) => void
  } = $props()
  const paperFile = $derived(page.file)
  const paperNumber = $derived(page.page)
  const sheetWide = $derived(page.width)
  const backed: { at: PaperAt; number: number } | null = $derived(
    near && paperFile && paperNumber ? { at: { file: paperFile, note, root, card: false }, number: paperNumber } : null,
  )
  const paper = new ShownPaper(
    () => backed,
    () => backed && { ...boxOf(page), fit: 1, sharp: pixelRatio.now / unit, seen },
  )
  const uninked = $derived.by(() => {
    if (!inked) return 'none'
    const part = (y: number) => Math.min(Math.max((y - page.y) / page.height, 0), 1) * 100
    const [above, below] = [part(inked.y), 100 - part(inked.y + inked.height)]
    return above > below ? `inset(0 0 ${100 - above}%)` : `inset(${100 - below}% 0 0)`
  })
  const WORDS_AFTER = 200
  let words = $state<HTMLDivElement>()
  let read = $state.raw<Words | null>(null)
  let wordsWanted = $state(false)
  $effect(() => {
    if (still && (!seen || overlaps(page, seen))) wordsWanted = true
  })
  $effect(() => {
    const layer = words
    const wide = sheetWide
    if (!wordsWanted || !layer || !backed || !wide) return
    const { at, number } = backed
    paperEdition(at)
    const leaving = new AbortController()
    const timer = setTimeout(() => {
      void wordsInto(at, number, wide, layer, leaving.signal).then((found) => {
        if (!leaving.signal.aborted) read = found
      })
    }, WORDS_AFTER)
    return () => {
      clearTimeout(timer)
      leaving.abort()
      layer.replaceChildren()
      read = null
    }
  })
  let links = $state.raw<readonly PaperLink[]>([])
  $effect(() => {
    if (!wordsWanted || !backed) return
    paperEdition(backed.at)
    const leave = arriving(linksOf(backed.at, backed.number), (found) => (links = found))
    return () => {
      leave()
      links = []
    }
  })
  const said = $derived(read && wordsOfRuns(read.runs, read.divs))
  const sought = $derived(said && term ? placesOnPaper(said.text, term) : [])
  const chosen = $derived(current?.nth)
  const hits = $derived.by(() => {
    const layer = words
    if (!said || !layer || !sought.length) return []
    const whole = layer.getBoundingClientRect()
    if (!whole.width || !whole.height) return []
    return sought.flatMap((one, nth) => {
      const spans = spansOver(marking || nth === chosen ? said.pieces : [], one.at, one.length)
      const boxes = spans.flatMap(({ node, from, to }) => {
        const range = document.createRange()
        range.setStart(node, from)
        range.setEnd(node, to)
        return [...range.getClientRects()]
      })
      return sideBySide(boxes).map((box) => ({
        current: nth === chosen,
        x: (box.x - whole.left) / whole.width,
        y: (box.y - whole.top) / whole.height,
        width: box.width / whole.width,
        height: box.height / whole.height,
      }))
    })
  })
  $effect(() => {
    const shown = hits.find((one) => one.current)
    if (!shown || !current) return
    onfound?.(current, {
      x: page.x + shown.x * page.width,
      y: page.y + shown.y * page.height,
      width: shown.width * page.width,
      height: shown.height * page.height,
    })
  })
  let view = $state.raw<PaperView | null>(null)
  $effect(() => {
    if (!marks.length || !backed) return
    return arriving(viewOf(backed.at, backed.number), (found) => (view = found))
  })
  const shownMarks = $derived.by(() => {
    if (!view?.width || !view.height) return []
    const { width, height } = view
    const point = toViewport(view.transform)
    return marks.flatMap((mark) =>
      mark.quads.map((quad) => {
        const box = quadBox(quad, point)
        return {
          colour: COLOURS[mark.colour] ?? COLOURS[0],
          x: box.left / width,
          y: box.top / height,
          width: box.width / width,
          height: box.height / height,
        }
      }),
    )
  })
</script>

<div
  class="sheet"
  data-page={page.id}
  class:ruled={page.pattern !== 'blank'}
  style="{boxStyle(page)}; {rulingStyle(page.pattern, rulingStep(page.pattern, page.spacing))}"
  style:--unit={unit}
  aria-hidden="true"
>
  {#if rough && paperFile}
    <div class="rough"><PagesThumb {page} {store} {palette} {root} rough="paper" /></div>
  {/if}
  {#if backed}
    <canvas {@attach paper.sheet} class:there={!!paper.paper}></canvas>
    {#if paper.part}
      <canvas {@attach paper.close} class="close" class:there={paper.there} style={paper.place}></canvas>
    {/if}
  {/if}
  {#if rough}
    <div class="rough" style:clip-path={uninked}><PagesThumb {page} {store} {palette} {root} rough="ink" /></div>
  {/if}
  {#each hits as hit, index (index)}
    <span class="hit" class:current={hit.current} style={partStyle(hit)}></span>
  {/each}
  {#if backed}
    <div class="words" class:live={selectable} bind:this={words}></div>
  {/if}
  {#each links as link, index (index)}
    <span
      class="orden-press link"
      class:live={following}
      class:is-link={following}
      data-url={link.url}
      data-paper={link.paper}
      title={link.url ?? `Page ${String(link.paper)}`}
      style={partStyle({ x: link.left, y: link.top, width: link.width, height: link.height })}
    ></span>
  {/each}
  {#each shownMarks as mark, index (index)}
    <span class="mark" style={partStyle(mark)} style:background={mark.colour}></span>
  {/each}
  {#if paper.lost}
    <span class="missing">The paper could not be read</span>
  {/if}
  <span class="number">{number}</span>
</div>

<style>
  .sheet {
    position: absolute;
    background-color: var(--surface);
    background-repeat: repeat;
    isolation: isolate;
    outline: calc(1px * var(--unit)) solid var(--line);
    outline-offset: calc(-1px * var(--unit));
    border-radius: calc(2px * var(--unit));
    box-shadow: 0 calc(1px * var(--unit)) calc(3px * var(--unit)) rgb(0 0 0 / 0.08);
    pointer-events: none;
    overflow: hidden;
  }
  .sheet > canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
  }
  .sheet > canvas.there {
    opacity: 1;
  }
  .rough,
  .rough > :global(canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .sheet > canvas.close {
    inset: auto;
  }
  .words {
    position: absolute;
    inset: 0;
    contain: strict;
    --unit: initial;
    color: transparent;
    text-align: initial;
    text-rendering: geometricPrecision;
    text-size-adjust: none;
    forced-color-adjust: none;
    transform-origin: 0 0;
  }
  .words > :global(*) {
    position: absolute;
    width: max-content;
    white-space: pre;
    transform-origin: 0 0;
  }
  .words :global(span) {
    pointer-events: none;
    vertical-align: top;
  }
  .words.live > :global(div) {
    pointer-events: auto;
    cursor: text;
    user-select: text;
    -webkit-user-select: text;
  }
  .words :global(::selection) {
    background: color-mix(in srgb, var(--accent) 35%, transparent);
  }
  .hit {
    position: absolute;
    border-radius: calc(1px * var(--unit));
    background: var(--accent-soft);
    outline: calc(1px * var(--unit)) solid var(--accent-line);
    mix-blend-mode: multiply;
  }
  .hit.current {
    background: color-mix(in srgb, var(--accent) 45%, transparent);
    outline: calc(1px * var(--unit)) solid var(--accent);
  }
  .mark {
    position: absolute;
    border-radius: calc(1px * var(--unit));
    opacity: 0.3;
  }
  .link {
    position: absolute;
    border-radius: calc(2px * var(--unit));
  }
  .link.live {
    pointer-events: auto;
  }
  .missing {
    position: absolute;
    inset-inline: 0;
    top: calc(12px * var(--unit));
    color: var(--muted);
    font: calc(12px * var(--unit)) / 1.4 var(--font-ui);
    text-align: center;
    user-select: none;
    -webkit-user-select: none;
  }
  .number {
    position: absolute;
    inset-inline-end: calc(10px * var(--unit));
    bottom: calc(6px * var(--unit));
    color: var(--muted);
    font: calc(11px * var(--unit)) / 1 var(--font-ui);
    opacity: 0.55;
    user-select: none;
    -webkit-user-select: none;
  }
</style>
