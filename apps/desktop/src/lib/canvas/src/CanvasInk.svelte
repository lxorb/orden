<script lang="ts">
  import { untrack } from 'svelte'
  import { type Camera, turnOf } from '../../camera/src/api'
  import type { CanvasNode, InkPoint, InkStroke } from '@orden/markdown/canvas'
  import { inkOnPaper, liveOnPaper, type Palette, paperInk, type Point, type View } from '../../plane/src/api'
  import { InkTiles, wantedBy } from './tiles'
  import { LiveTiles } from './live-tiles'
  import { TileShelf } from './shelf'
  import { repaints } from '../../repaints/src/api'
  import { pixelRatio } from '../../ui-controls/src/api'
  import { atRest, eachFrame } from './each-frame'

  const {
    ink: strokes,
    live: line,
    papers,
    ahead,
    camera,
    width,
    height,
    origin,
    picked,
    palette,
  }: {
    ink: readonly InkStroke[]
    live: InkStroke | null
    papers: readonly CanvasNode[]
    ahead: readonly InkPoint[]
    camera: Camera
    width: number
    height: number
    origin?: Point
    picked: ReadonlySet<string>
    palette: Palette
  } = $props()
  const follows = (_value: unknown) => undefined
  const inkOfPaper = $derived.by(() => {
    follows(palette)
    return paperInk()
  })
  const ink = $derived(inkOnPaper(strokes, papers, inkOfPaper))
  const live = $derived(line && liveOnPaper(line, papers, inkOfPaper))
  const MARGIN = 240
  const STILL = 120
  const MOVING_TIME = 3
  const NEAREST = 0.4
  const FURTHEST = 3
  let below = $state<HTMLElement>()
  let above = $state<HTMLElement>()
  const ratio = $derived(Math.min(3, pixelRatio.now))
  const turned = $derived(turnOf(camera) !== 0)
  let able: boolean | null = null
  const paints = (): boolean =>
    (able ??= typeof Path2D === 'function' && document.createElement('canvas').getContext('2d') !== null)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- the levels on screen, moved by hand, never rendered from
  const shelves = new Set<TileShelf>()
  const tiles = untrack(
    () =>
      new InkTiles((scale) => {
        const made: TileShelf = new TileShelf(below ?? document.createElement('div'), ratio, scale, () => {
          shelves.delete(made)
        })
        shelves.add(made)
        place(made)
        return made
      }),
  )
  const zero = $derived(origin ?? { x: width / 2 - camera.x * camera.scale, y: height / 2 - camera.y * camera.scale })
  function place(shelf: TileShelf) {
    shelf.move(zero.x, zero.y, (camera.scale * ratio) / shelf.scale)
  }
  let pending = false
  let held = ''
  function reach(scale: number, view: View): string {
    const wanted = wantedBy(view, scale)
    const ends = (pick: (one: { across: number; down: number }) => number) => {
      const all = wanted.map(pick)
      const low = all.reduce((least, one) => Math.min(least, one), Infinity)
      const high = all.reduce((most, one) => Math.max(most, one), -Infinity)
      return `${low}:${high}`
    }
    return `${scale} ${ends((one) => one.across)} ${ends((one) => one.down)}`
  }
  const viewNow = (): View => {
    const margin = still ? MARGIN : 0
    return { camera, width: width + 2 * margin, height: height + 2 * margin, ratio }
  }
  function rasterise(scale: number) {
    untrack(() => {
      if (!below || !width || !height || !paints()) return
      const view = viewNow()
      pending = tiles.paint(ink, view, palette, picked, scale, still ? undefined : MOVING_TIME)
      held = reach(scale, view)
      for (const shelf of shelves) place(shelf)
      if (pending) filling ||= requestAnimationFrame(fill)
    })
  }
  const exact = () => camera.scale * ratio
  function levelNow(): number {
    const level = tiles.wanted
    if (!level || still) return exact()
    const k = exact() / level
    return k < NEAREST || k > FURTHEST ? exact() : level
  }
  let filling = 0
  function fill() {
    filling = 0
    const level = levelNow()
    if (!still && level === tiles.scale) return
    rasterise(level)
  }
  let still = true
  let resting = (): void => undefined
  function moved() {
    still = false
    resting()
    resting = atRest(STILL, () => {
      still = true
      rasterise(exact())
    })
  }
  let everDrawn = false
  const edited = eachFrame(() => rasterise(levelNow()))
  $effect(() => {
    follows(ink)
    follows(picked)
    follows(palette)
    follows(ratio)
    follows(width)
    follows(height)
    if (everDrawn) {
      edited.now()
      return
    }
    everDrawn = true
    filling ||= requestAnimationFrame(fill)
  })
  let repainted = untrack(() => repaints.now)
  $effect(() => {
    if (repaints.now === repainted) return
    repainted = repaints.now
    tiles.remove()
    filling ||= requestAnimationFrame(fill)
  })
  let was: Camera | null = null
  $effect(() => {
    const now = camera
    follows(width)
    follows(height)
    for (const shelf of shelves) place(shelf)
    const before = was
    was = { ...now }
    if (!before || !everDrawn) return
    if (before.x === now.x && before.y === now.y && before.scale === now.scale) return
    untrack(() => {
      if (before.scale !== now.scale || !still) moved()
      const level = levelNow()
      if (level !== tiles.wanted || reach(level, viewNow()) !== held) filling ||= requestAnimationFrame(fill)
    })
  })
  let wet: LiveTiles | null = null
  let wetAt = ''
  $effect(() => {
    const one = live
    const guessed = ahead
    const into = above
    const at = `${zero.x} ${zero.y} ${camera.scale} ${ratio} ${repaints.now}`
    if (!one || !into || !paints()) {
      if (!wet?.ink.stroke) return
      untrack(() => rasterise(levelNow()))
      wet.clear()
      return
    }
    if (wet && wetAt !== at) {
      wet.remove()
      wet = null
    }
    wetAt = at
    if (!wet) {
      const scale = camera.scale * ratio
      const shelf = new TileShelf(into, ratio, scale)
      place(shelf)
      wet = new LiveTiles(shelf, scale)
    }
    wet.draw(one, guessed, palette)
  })
  $effect(() => () => {
    resting()
    cancelAnimationFrame(filling)
    edited.cancel()
    tiles.remove()
    wet?.remove()
  })
</script>

<div class="ink settled" class:turned bind:this={below} aria-hidden="true"></div>

<div class="ink live" class:turned bind:this={above} aria-hidden="true"></div>

<style>
  .ink {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    pointer-events: none;
    z-index: var(--z-drawn);
  }
  .ink > :global(.level) {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
    will-change: transform;
  }
  .ink > :global(.level > canvas) {
    position: absolute;
  }
  .ink:not(.turned) > :global(.level.exact > canvas) {
    clip: rect(var(--tile-in), var(--tile-out), var(--tile-out), var(--tile-in));
  }
</style>
