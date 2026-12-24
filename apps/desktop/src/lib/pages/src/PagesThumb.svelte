<script lang="ts">
  import { untrack } from 'svelte'
  import type { PageNode } from '@orden/markdown/canvas'
  import { inkOnPaper, isPaper, paintSketch, type Palette, paperInk } from '../../plane/src/api'
  import { densityFor, paperOf } from '../../pdf/src/api'
  import { repaints } from '../../repaints/src/api'
  import type { PagesStore } from './store.svelte'
  import { sameSheet, type SheetDrawn, sheetDrawn, thumbSize } from './thumbs'

  const { page, store, palette, root }: { page: PageNode; store: PagesStore; palette: Palette; root: string | null } =
    $props()
  const WIDE = 104
  const SETTLE = 600
  const follows = (..._values: unknown[]) => undefined
  let element = $state<HTMLCanvasElement>()
  let near = $state(typeof IntersectionObserver === 'undefined')
  let shown: { sheet: SheetDrawn; repaint: number } | null = null
  let inked: HTMLCanvasElement | null = null
  let drawing = new AbortController()
  $effect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) near = entry.isIntersecting
      },
      { rootMargin: '50% 0px' },
    )
    watcher.observe(element)
    return () => watcher.disconnect()
  })
  $effect(() => {
    if (!near) return
    untrack(() => void draw())
    return () => drawing.abort()
  })
  $effect(() => {
    follows(store.canvas, palette, repaints.now)
    const timer = window.setTimeout(() => void draw(), SETTLE)
    return () => window.clearTimeout(timer)
  })
  async function draw() {
    if (!near || !element) return
    const { ink } = store.canvas
    const sheet = sheetDrawn(page, isPaper(page) ? inkOnPaper(ink, [page], paperInk([page])) : ink, palette)
    const repaint = repaints.now
    drawing.abort()
    if (shown?.repaint === repaint && sameSheet(shown.sheet, sheet)) return
    shown = null
    drawing = new AbortController()
    const { signal } = drawing
    const { scale, tall, ratio, width, height } = thumbSize(page, WIDE, Math.min(2, window.devicePixelRatio || 1))
    sized(element, width, height)
    const ctx = element.getContext('2d')
    if (!ctx) return
    const on = element
    const backed = !!page.file && !!page.page
    const paper =
      page.file && page.page
        ? await paperOf(store.paperAt(page.file, root), page.page, signal, true, densityFor(scale * ratio))
        : null
    if (signal.aborted) return
    if (paper || !backed) shown = { sheet, repaint }
    const over = paper ? (inked ??= document.createElement('canvas')) : on
    sized(over, width, height)
    const into = over.getContext('2d')
    const camera = { x: page.x + page.width / 2, y: page.y + page.height / 2, scale }
    if (into) paintSketch(into, sheet.ink, { camera, width: WIDE, height: tall, ratio }, palette)
    if (!paper) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(paper.image, 0, 0, width, height)
    ctx.drawImage(over, 0, 0)
  }
  function sized(on: HTMLCanvasElement, width: number, height: number) {
    if (on.width !== width) on.width = width
    if (on.height !== height) on.height = height
  }
</script>

<canvas aria-hidden="true" data-page={page.id} style:aspect-ratio="{page.width} / {page.height}" bind:this={element}
></canvas>
