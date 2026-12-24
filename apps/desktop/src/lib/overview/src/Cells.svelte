<script lang="ts">
  import { onDestroy } from 'svelte'
  import { dur, stillness } from '../../platform/src/api'
  import { bubblesOf, crownOf, pathOf, SWAY_MS, wobbleOf } from './bubble'
  import type { Box } from './layout'
  import { boundsOf, middleOf, type Outline } from './outline'

  interface Shown {
    key: string
    name: string
    tint: string | null
    on: boolean
  }
  const {
    cells,
    pushed,
    holding,
    inside,
  }: {
    cells: readonly Shown[]
    inside: (key: string) => readonly Box[]
    holding: boolean
    pushed: () => { key: string; boxes: readonly Box[] } | null
  } = $props()
  interface Drawn {
    holder: SVGSVGElement | null
    name: HTMLElement | null
    reach: Outline | null
    sway: Animation | null
    size: number
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const drawn = new Map<string, Drawn>()
  function part(key: string): Drawn {
    const one = drawn.get(key) ?? { holder: null, name: null, reach: null, sway: null, size: 0 }
    drawn.set(key, one)
    return one
  }
  function bubble(holder: SVGSVGElement, key: string) {
    const one = part(key)
    one.holder = holder
    return {
      destroy() {
        one.sway?.cancel()
        if (drawn.get(key) === one) drawn.delete(key)
      },
    }
  }
  function named(name: HTMLElement, key: string) {
    part(key).name = name
  }
  function seedOf(key: string): number {
    let hash = 7
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) % 9973
    return hash / 9973
  }
  function sway(key: string, one: Drawn) {
    if (!one.reach || stillness() || typeof one.holder?.animate !== 'function') return
    const { w, h } = boundsOf(one.reach)
    const size = Math.max(w, h) / 2
    if (one.sway && Math.abs(size - one.size) <= one.size / 4) {
      one.sway.play()
      return
    }
    const seed = seedOf(key)
    const at = one.sway?.currentTime ?? seed * SWAY_MS
    one.sway?.cancel()
    one.size = size
    one.sway = one.holder.animate(wobbleOf(size, seed), {
      duration: dur(SWAY_MS),
      iterations: Number.POSITIVE_INFINITY,
    })
    one.sway.currentTime = at
  }
  const REST_MS = 700
  let hushed = true
  let rest = 0
  function hush() {
    if (!hushed) for (const one of drawn.values()) one.sway?.pause()
    hushed = true
    clearTimeout(rest)
    rest = window.setTimeout(stir, REST_MS)
  }
  function stir() {
    if (frame) return
    hushed = false
    for (const [key, one] of drawn) sway(key, one)
  }
  let frame = 0
  let last = ''
  function tick() {
    const hand = pushed()
    const all = cells.flatMap(({ key }) => {
      const boxes = [...inside(key), ...(hand?.key === key ? hand.boxes : [])]
      return boxes.length ? [{ key, boxes }] : []
    })
    bubblesOf(all.map(({ boxes }) => boxes)).forEach(({ reach, points }, i) => {
      const key = all[i]?.key ?? ''
      const one = drawn.get(key)
      const { x, y } = middleOf(reach)
      const crown = crownOf(points)
      if (one?.name) one.name.style.translate = `${crown.x}px ${crown.y}px`
      if (!one?.holder) return
      one.reach = reach
      one.holder.style.transformOrigin = `${Math.round(x)}px ${Math.round(y)}px`
      one.holder.firstElementChild?.setAttribute('d', pathOf(points))
    })
    const seen = JSON.stringify(all)
    frame = hand !== null || seen !== last ? requestAnimationFrame(tick) : 0
    last = seen
    hush()
  }
  export function wake() {
    if (!frame && (cells.length || holding)) frame = requestAnimationFrame(tick)
  }
  $effect(() => {
    if (cells.length || holding) wake()
  })
  onDestroy(() => {
    cancelAnimationFrame(frame)
    clearTimeout(rest)
  })
</script>

<svelte:window onpointermovecapture={hush} onpointerdowncapture={hush} onkeydowncapture={hush} onwheelcapture={hush} />

{#each cells as cell (cell.key)}
  <svg class="cells" width="1" height="1" aria-hidden="true" use:bubble={cell.key}>
    <path class="bubble" class:is-on={cell.on} style:--tint={cell.tint ?? 'var(--accent)'} />
  </svg>
{/each}
{#each cells as cell (cell.key)}
  <span class="name" class:is-on={cell.on} data-space-name={cell.key} aria-hidden="true" use:named={cell.key} dir="auto"
    >{cell.name}</span
  >
{/each}

<style>
  .cells {
    position: absolute;
    top: 0;
    left: 0;
    overflow: visible;
    pointer-events: none;
  }
  .bubble {
    fill: color-mix(in srgb, var(--tint) 7%, transparent);
    stroke: color-mix(in srgb, var(--tint) 50%, transparent);
    stroke-width: calc(3px * var(--overview-line, 1));
    stroke-linejoin: round;
  }
  .bubble.is-on {
    fill: color-mix(in srgb, var(--tint) 11%, transparent);
    stroke: color-mix(in srgb, var(--tint) 70%, transparent);
  }
  .name {
    position: absolute;
    top: 0;
    left: 0;
    color: var(--muted);
    font-size: var(--overview-cell-name);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    pointer-events: none;
    transform-origin: 0 0;
    scale: var(--overview-space-names);
    transform: translate(-50%, calc(-100% - var(--space-2)));
  }
  .name.is-on {
    color: var(--text-strong);
  }
  [dir='auto'] {
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
</style>
