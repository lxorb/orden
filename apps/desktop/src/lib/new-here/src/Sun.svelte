<script lang="ts">
  import { onDestroy } from 'svelte'
  import { MARKS } from '../../marks/src/api'
  import type { IconNode } from '../../ui-kit/src/api'
  import { KINDS, lineTitle, MOST_SLOTS, type NewKindRow, type Slot } from './new-kinds'
  import { Motion } from './springs.svelte'
  import {
    type Aim,
    aimed,
    arcPath,
    at as pointAt,
    centreOf,
    HUB,
    hovered,
    INNER,
    LIFT,
    middleOf,
    optionPiece,
    outlineOf as walkRound,
    type Point,
    PULL,
    quarterPiece,
    REACH,
    RESTING,
  } from './sun-shape'

  const {
    id,
    slots,
    aim,
    touch,
    locked,
    onaim,
    onpick,
  }: {
    id: string
    slots: Slot[]
    aim: Aim
    touch: boolean
    locked: boolean
    onaim: (next: Aim) => void
    onpick: (slot: number, index: number, others: boolean) => void
  } = $props()

  const EACH = 64
  const LEAVING = 160
  const MOVED = 8
  const OPEN_STAGGER = 45
  const CLOSE_STAGGER = 18
  const motion = new Motion(MOST_SLOTS, KINDS)
  let root = $state<HTMLElement>()
  let svg = $state<SVGSVGElement>()
  let room = $state.raw<DOMRectReadOnly>()
  let leaving = 0
  let hand: { id: number; x: number; y: number; is: 'down' | 'dragging' | 'spent' } | null = null
  const counts = $derived(slots.map((kinds) => kinds.length))
  const scale = $derived(room?.width ? room.width / (REACH * 2) : 1)
  const labelled = $derived(scale >= 0.7)
  const titled = $derived(scale >= 0.42)
  const words = $derived(Math.min(19, 15 / Math.max(scale, 0.01)))
  onDestroy(() => {
    clearTimeout(leaving)
    motion.stop()
  })

  const iconOf = (one: NewKindRow): IconNode => one.icon ?? MARKS[one.mark]
  const isPicked = (slot: number, index: number) => aim.open === slot && aim.index === index
  const moved = ([x, y]: Point, rest = '') => `translate(${x.toFixed(2)} ${y.toFixed(2)})${rest}`
  const liftOf = (slot: number) => motion.lifts[slot]?.value ?? 0
  const pullOf = (one: NewKindRow) => Math.min(1, motion.of[one.kind].pull.value / PULL)
  const pieceOf = (one: NewKindRow, slot: number, index: number) => {
    const { grow, pull } = motion.of[one.kind]
    return optionPiece(slot, index, counts, { grown: grow.value, lift: liftOf(slot), pull: pull.value })
  }

  $effect.pre(() => {
    slots.forEach((kinds, slot) => {
      const on = slot === aim.open
      motion.lifts[slot]?.aim(on ? 1 : 0)
      kinds.forEach((one, index) => {
        const { grow, pull } = motion.of[one.kind]
        grow.aim(on ? 1 : 0, on ? index * OPEN_STAGGER : (kinds.length - 1 - index) * CLOSE_STAGGER)
        if (!on) pull.aim(0)
      })
    })
    motion.wake()
  })
  function pullTo(at: Aim, pull: number) {
    slots.forEach((kinds, slot) =>
      kinds.forEach((one, index) => motion.of[one.kind].pull.aim(at.open === slot && at.index === index ? pull : 0)),
    )
    motion.wake()
  }

  function pointOf({ clientX, clientY }: MouseEvent): Point {
    const box = root?.getBoundingClientRect()
    if (!box?.width || !slots.length) return [0, 0]
    const unit = (REACH * 2) / box.width
    return [(clientX - box.left) * unit - REACH, (clientY - box.top) * unit - REACH]
  }
  function calm() {
    clearTimeout(leaving)
    leaving = 0
  }
  function hover(event: PointerEvent, next: Aim) {
    if (touch || event.pointerType === 'touch' || hand?.is === 'dragging' || locked) return
    if (next.open !== null) {
      calm()
      onaim(next)
    } else if (aim.open !== null && !leaving) {
      const was = aim
      leaving = window.setTimeout(() => {
        leaving = 0
        if (aim === was) onaim(RESTING)
      }, LEAVING)
    }
  }
  function press(event: PointerEvent) {
    const { pointerId, clientX, clientY } = event
    hand = locked || event.button > 0 ? null : { id: pointerId, x: clientX, y: clientY, is: 'down' }
  }
  function move(event: PointerEvent) {
    const point = pointOf(event)
    const far = !!hand && Math.hypot(event.clientX - hand.x, event.clientY - hand.y) >= MOVED
    if (hand?.id !== event.pointerId || hand.is === 'spent' || (hand.is === 'down' && !far)) {
      hover(event, hovered(point, aim.open, counts))
      return
    }
    if (hand.is === 'down') {
      hand.is = 'dragging'
      calm()
      root?.setPointerCapture(event.pointerId)
    }
    const { aim: next, pull } = aimed(point, aim.open, counts)
    onaim(next)
    pullTo(next, pull)
    if (next.open === null || next.index === null || pull < PULL) return
    hand.is = 'spent'
    onpick(next.open, next.index, false)
  }
  function lift(event: PointerEvent) {
    if (hand?.id !== event.pointerId) return
    if (hand.is === 'down') hand = null
    if (hand?.is !== 'dragging') return
    hand.is = 'spent'
    pullTo(RESTING, 0)
    onaim(RESTING)
  }
  function pressed(event: MouseEvent): Aim {
    const over = hovered(pointOf(event), aim.open, counts)
    if (over.open !== null || !(event.target instanceof Element)) return over
    const group = event.target.closest<SVGElement>('[data-slot]')
    const option = event.target.closest<SVGElement>('[data-index]')
    return group ? { open: Number(group.dataset.slot), index: option && Number(option.dataset.index) } : RESTING
  }
  function click(event: MouseEvent) {
    const dragged = hand?.is === 'spent'
    hand = null
    const { open, index } = pressed(event)
    if (dragged || locked || open === null) return
    if (index !== null && aim.open === open) onpick(open, index, event.shiftKey)
    else if (counts[open] === 1) onpick(open, 0, event.shiftKey)
    else if (touch || aim.open !== open) onaim(aim.open === open ? RESTING : { open, index: null })
  }
  function menu(event: MouseEvent) {
    const { open, index } = pressed(event)
    if (open === null || index === null || !slots[open]?.[index]?.others) return
    event.preventDefault()
    onpick(open, index, true)
  }

  export async function outlineOf(one: NewKindRow, slot: number, index: number): Promise<Point[] | null> {
    const isThere = () => svg && slots[slot]?.[index]?.kind === one.kind
    while (isThere() && motion.of[one.kind].grow.value <= 0.98) await new Promise(requestAnimationFrame)
    const matrix = svg?.getScreenCTM()
    if (!matrix) return null
    const { a, b, c, d, e, f } = matrix
    return walkRound(pieceOf(one, slot, index), EACH).map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  }
</script>

{#snippet glyph(icon: IconNode, x: number, y: number, wide: number)}
  <svg class="glyph" {x} {y} width={wide} height={wide} viewBox="0 0 24 24">
    {#each icon as [tag, attrs] (JSON.stringify(attrs))}
      <svelte:element this={tag} {...attrs} />
    {/each}
  </svg>
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
  class="sun"
  bind:this={root}
  bind:contentRect={room}
  class:dim={aim.open !== null}
  style:--words={`${words}px`}
  onpointerdown={press}
  onpointermove={move}
  onpointerup={lift}
  onpointercancel={lift}
  onpointerleave={(event) => hover(event, RESTING)}
  onclick={click}
  oncontextmenu={menu}
>
  <svg bind:this={svg} viewBox={`${-REACH} ${-REACH} ${REACH * 2} ${REACH * 2}`}>
    {#each slots as kinds, at (at)}
      {@const open = aim.open === at}
      {@const [first] = kinds}
      {@const middle = middleOf(at, slots.length)}
      {@const [x, y] = pointAt((HUB + INNER) / 2 + 4, middle)}
      <g class="group" data-slot={at} data-line={first.line}>
        {#each kinds as one, index (one.kind)}
          {@const piece = pieceOf(one, at, index)}
          {@const grown = motion.of[one.kind].grow.value}
          {@const pull = pullOf(one)}
          {@const shown = Math.min(1, Math.max(0, (grown - 0.45) / 0.55))}
          {@const drawn = ((0.85 + 0.15 * shown) * (1 + 0.12 * pull)).toFixed(3)}
          <g
            class="option"
            class:picked={isPicked(at, index)}
            id={`${id}-${at}-${index}`}
            data-index={index}
            data-kind={one.kind}
            role="button"
            tabindex="-1"
            aria-label={one.label}
            aria-keyshortcuts={one.letter.toUpperCase()}
            aria-hidden={!open}
            style:opacity={Math.min(1, grown * 2.2) * (1 - 0.65 * (Math.min(1, motion.pulled / PULL) - pull))}
          >
            <path
              class="shape"
              d={grown > 0.001 ? arcPath(piece) : ''}
              style:fill={isPicked(at, index) && pull > 0.01
                ? `color-mix(in srgb, var(--accent) ${(16 + 14 * pull).toFixed(1)}%, var(--surface))`
                : undefined}
            />
            <g class="content" style:opacity={shown} transform={moved(centreOf(piece), ` scale(${drawn})`)}>
              {@render glyph(iconOf(one), labelled ? -13 : -15, labelled ? -35 : -23, labelled ? 26 : 30)}
              {#if labelled}
                <text class="label" y={4}>{one.label}</text>
              {/if}
              <text class="key" y={labelled ? 26 : 22}>{one.letter.toUpperCase()}</text>
            </g>
          </g>
        {/each}
        <g
          class="quarter"
          class:open
          id={`${id}-${at}`}
          data-quarter={first.line}
          role="button"
          tabindex="-1"
          aria-label={kinds.length === 1 ? first.label : lineTitle(first.line)}
          aria-expanded={kinds.length > 1 ? open : undefined}
          transform={moved(pointAt(LIFT * liftOf(at), middle))}
        >
          <path class="shape" d={arcPath(quarterPiece(at, slots.length))} />
          {@render glyph(iconOf(first), x - 15, y - (titled ? 27 : 15), 30)}
          {#if titled}
            <text class="title" {x} y={y + 18}>{lineTitle(first.line)}</text>
          {/if}
        </g>
      </g>
    {/each}
  </svg>
</div>

<style>
  .sun {
    width: 100%;
    aspect-ratio: 1;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .shape {
    fill: var(--surface);
    stroke: var(--line);
    stroke-width: 1;
    transition:
      fill var(--dur-fast) var(--ease-out),
      stroke var(--dur-fast) var(--ease-out);
  }
  .glyph {
    color: var(--muted);
    stroke: currentColor;
    stroke-width: 1.6;
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
    overflow: visible;
    transition: color var(--dur-fast) var(--ease-out);
  }
  text {
    fill: var(--text);
    font-family: var(--font-ui);
    font-size: var(--words);
    text-anchor: middle;
    dominant-baseline: middle;
    pointer-events: none;
    transition: fill var(--dur-fast) var(--ease-out);
  }
  .key {
    fill: var(--muted);
    font-family: var(--font-mono);
    font-size: calc(var(--words) * 0.73);
  }
  .content {
    pointer-events: none;
  }
  .quarter,
  .option {
    outline: none;
    cursor: default;
  }
  .quarter {
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .dim .quarter:not(.open) {
    opacity: 0.4;
  }
  .quarter.open .shape {
    fill: var(--surface-hover);
    stroke: var(--line-strong);
  }
  .quarter.open .glyph {
    color: var(--accent);
  }
  .quarter.open text {
    fill: var(--text-strong);
  }
  .option {
    filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 0%, transparent));
    transition: filter var(--dur-fast) var(--ease-out);
  }
  .option.picked {
    filter: drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 45%, transparent));
  }
  .option.picked .shape {
    fill: color-mix(in srgb, var(--accent) 16%, var(--surface));
    stroke: color-mix(in srgb, var(--accent) 90%, transparent);
  }
  .option.picked .glyph {
    color: var(--accent);
  }
  .option.picked .key {
    fill: var(--accent);
  }
  .option.picked .label {
    fill: var(--text-strong);
  }
</style>
