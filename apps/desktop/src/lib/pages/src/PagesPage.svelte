<script lang="ts">
  import { type PageNode, rulingStep } from '@orden/markdown/canvas'
  import { placedOn, ShownPaper } from '../../canvas/src/api'
  import { type Box, boxOf, overlaps } from '../../plane/src/api'
  import { rulingCss } from './ruling'
  import {
    boxOf as quadBox,
    COLOURS,
    type Highlight,
    linksOf,
    paperEdition,
    type PaperLink,
    type PaperView,
    spansOver,
    toViewport,
    viewOf,
    type Words,
    wordsInto,
    wordsOfRuns,
  } from '../../pdf/src/api'
  import { wordsEnd } from './words-end'
  import { pixelRatio } from '../../ui-controls/src/api'

  const {
    page,
    number,
    unit,
    notePath,
    root,
    shared = null,
    seen = null,
    still = true,
    marks = [],
    selectable = false,
    following = false,
    sought = [],
    current = null,
    onfound,
  }: {
    page: PageNode
    number: number
    unit: number
    notePath: string | null
    root: string | null
    shared?: string | null
    seen?: Box | null
    still?: boolean
    marks?: readonly Highlight[]
    selectable?: boolean
    following?: boolean
    sought?: readonly Sought[]
    current?: number | null
    onfound?: (box: Box) => void
  } = $props()
  interface Sought {
    at: number
    length: number
  }
  const paperFile = $derived(page.file)
  const paperNumber = $derived(page.page)
  const sheetWide = $derived(page.width)
  const backed = $derived(
    paperFile && paperNumber ? { at: { file: paperFile, note: notePath, root, shared }, number: paperNumber } : null,
  )
  const paper = new ShownPaper(
    () => backed,
    () => backed && { ...boxOf(page), fit: 1, sharp: pixelRatio.now / unit, seen },
  )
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
  $effect(() => {
    const layer = words
    if (layer && read) return wordsEnd(layer)
  })
  let links = $state.raw<readonly PaperLink[]>([])
  $effect(() => {
    if (!wordsWanted || !backed) return
    paperEdition(backed.at)
    let mine = true
    void linksOf(backed.at, backed.number).then((found) => {
      if (mine) links = found
    })
    return () => {
      mine = false
      links = []
    }
  })
  const hits = $derived.by(() => {
    const layer = words
    if (!read || !layer || !sought.length) return []
    const found = wordsOfRuns(read.runs, read.divs)
    const whole = layer.getBoundingClientRect()
    if (!whole.width || !whole.height) return []
    return sought.flatMap((one) =>
      spansOver(found.pieces, one.at, one.length).flatMap(({ node, from, to }) => {
        const range = document.createRange()
        range.setStart(node, from)
        range.setEnd(node, to)
        return [...range.getClientRects()].map((box) => ({
          current: one.at === current,
          x: (box.left - whole.left) / whole.width,
          y: (box.top - whole.top) / whole.height,
          width: box.width / whole.width,
          height: box.height / whole.height,
        }))
      }),
    )
  })
  $effect(() => {
    const shown = hits.find((one) => one.current)
    if (!shown) return
    onfound?.({
      x: page.x + shown.x * page.width,
      y: page.y + shown.y * page.height,
      width: shown.width * page.width,
      height: shown.height * page.height,
    })
  })
  let view = $state.raw<PaperView | null>(null)
  $effect(() => {
    if (!marks.length || !backed) return
    let mine = true
    void viewOf(backed.at, backed.number).then((found) => {
      if (mine) view = found
    })
    return () => {
      mine = false
    }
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
  const ruling = $derived(rulingCss(page.pattern, rulingStep(page.pattern, page.spacing)))
  const ruled = $derived(
    page.pattern === 'dots' ? `${rulingStep('dots', page.spacing)}px ${rulingStep('dots', page.spacing)}px` : 'auto',
  )
</script>

<div
  class="sheet"
  data-page={page.id}
  class:ruled={page.pattern !== 'blank'}
  style:left="{page.x}px"
  style:top="{page.y}px"
  style:width="{page.width}px"
  style:height="{page.height}px"
  style:background-image={ruling}
  style:background-size={ruled}
  style:--unit={unit}
  aria-hidden="true"
>
  {#if backed}
    <canvas {@attach paper.sheet} class:there={!!paper.paper}></canvas>
    {#if paper.part}
      <canvas {@attach paper.close} class="close" class:there={paper.there} style={paper.place}></canvas>
    {/if}
  {/if}
  {#each hits as hit, index (index)}
    <span class="hit" class:current={hit.current} style={placedOn(hit)}></span>
  {/each}
  {#if backed}
    <div class="words" class:live={selectable} bind:this={words}></div>
  {/if}
  {#each links as link, index (index)}
    <span
      class="link"
      class:live={following}
      data-url={link.url}
      data-paper={link.paper}
      title={link.url ?? `Page ${String(link.paper)}`}
      style={placedOn({ x: link.left, y: link.top, width: link.width, height: link.height })}
    ></span>
  {/each}
  {#each shownMarks as mark, index (index)}
    <span class="mark" style={placedOn(mark)} style:background={mark.colour}></span>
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
    border: calc(1px * var(--unit)) solid var(--line);
    border-radius: calc(2px * var(--unit));
    box-shadow: 0 calc(1px * var(--unit)) calc(3px * var(--unit)) rgb(0 0 0 / 0.08);
    pointer-events: none;
    overflow: hidden;
  }
  .sheet canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .sheet canvas.there {
    opacity: 1;
  }
  .sheet canvas.close {
    inset: auto;
    transition: none;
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
  }
  .words :global(span) {
    pointer-events: none;
    vertical-align: top;
    transform-origin: 0 0;
  }
  .words.live > :global(div) {
    pointer-events: auto;
    cursor: text;
    user-select: text;
    -webkit-user-select: text;
  }
  .words :global(.end.end) {
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-base) - 1);
    width: auto;
    pointer-events: none;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .words.live:global(.selecting) :global(.end.end) {
    pointer-events: auto;
  }
  .words :global(::selection) {
    background: color-mix(in srgb, var(--accent) 35%, transparent);
  }
  .hit {
    position: absolute;
    border-radius: calc(1px * var(--unit));
    background: color-mix(in srgb, var(--accent) 22%, transparent);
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
    cursor: pointer;
  }
  @media (hover: hover) {
    .link.live:hover {
      background: color-mix(in srgb, var(--accent) 12%, transparent);
    }
  }
  .missing {
    position: absolute;
    inset-inline: 0;
    top: calc(12px * var(--unit));
    color: var(--muted);
    font: calc(12px * var(--unit)) / 1.4 var(--font-ui, inherit);
    text-align: center;
    user-select: none;
    -webkit-user-select: none;
  }
  .number {
    position: absolute;
    inset-inline-end: calc(10px * var(--unit));
    bottom: calc(6px * var(--unit));
    color: var(--muted);
    font: calc(11px * var(--unit)) / 1 var(--font-ui, inherit);
    opacity: 0.55;
    user-select: none;
    -webkit-user-select: none;
  }
</style>
