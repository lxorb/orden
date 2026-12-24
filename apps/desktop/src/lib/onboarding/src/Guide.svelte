<script lang="ts">
  import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
  import { onMount, tick } from 'svelte'
  import { dur, fade } from '../../platform/src/api'
  import { imeTook, layer } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'
  import { gate } from './gate.svelte'
  import {
    allBut,
    type Box,
    EDGE,
    placeCard,
    placePointer,
    shownBox,
    STOPS,
    type Stop,
    stopAfter,
    type Walk,
    walked,
    type Window,
  } from './guide'
  import { hiddenKinds } from '../../gates/src/api'

  const PAD = 4
  const RADIUS = 10
  const POINTER = 28
  const GAP = 8
  const TURNS = { below: 0, left: 90, above: 180, right: 270, within: 0 }
  const FOCUSES = 'button, [tabindex="0"], [contenteditable="true"]'
  const UNRINGED = { preventScroll: true, focusVisible: false }
  const EDITS = new Set(['a', 'c', 'v', 'x', 'y', 'z'])
  let walk = $state.raw<Walk>({ at: 0, to: null, since: 0 })
  let room = $state.raw({ width: innerWidth, height: innerHeight })
  let target = $state.raw<Box | null>(null)
  let marked = $state.raw<Box | null>(null)
  let written = $state(false)
  let width = $state(0)
  let height = $state(0)
  let card = $state<HTMLElement>()
  const at = $derived(walk.at)
  const stop = $derived(STOPS[at] ?? STOPS[0])
  const last = $derived(at === STOPS.length - 1)
  const pointing = $derived(stop.does === 'press' && target !== null)
  const spot = $derived(padded(marked ?? target))
  const placed = $derived(placeCard(target && spot, { width, height }, room, pointing ? POINTER + 2 * GAP : EDGE))
  const pointer = $derived(placePointer(spot, placed.side, POINTER, GAP))

  function padded(box: Box | null): Box {
    if (!box) return { x: room.width / 2, y: room.height / 2, width: 0, height: 0 }
    const x = Math.max(0, box.x - PAD)
    const y = Math.max(0, box.y - PAD)
    return {
      x,
      y,
      width: Math.min(room.width, box.x + box.width + PAD) - x,
      height: Math.min(room.height, box.y + box.height + PAD) - y,
    }
  }
  const parts = (at?: string) => (at ? [...document.querySelectorAll<HTMLElement>(at)] : [])
  const same = (one: Box | null, other: Box | null) => JSON.stringify(one) === JSON.stringify(other)
  const drawn = (one: Stop) => !one.at || shownBox(parts(one.at), room) !== null
  const now = (): Window => ({
    notes: hiddenKinds.offers('note'),
    writing: workspace.active?.kind === 'note',
    bars: workspace.panes.fills === null,
    left: workspace.openOn('left') !== null,
    right: workspace.rightShows !== null,
  })
  async function arrived() {
    if (walk.at >= STOPS.length) {
      end()
      return
    }
    await tick()
    if (stop.does === 'read') reachable().at(-1)?.focus()
    else reachable()[0]?.focus(UNRINGED)
  }
  function next() {
    if (stop.does === 'write' && workspace.active) void workspace.save(workspace.active)
    walk = { ...walk, to: stopAfter(walk.at, now()) }
  }
  const end = () => (gate.guiding = false)
  function look(time: number) {
    const seen = { width: innerWidth, height: innerHeight }
    if (seen.width !== room.width || seen.height !== room.height) room = seen
    const { at } = walk
    walk = walked(walk, now(), drawn, time)
    if (walk.at !== at) void arrived()
    if (walk.to !== null) return
    const box = shownBox(parts(stop.at), room)
    if (!same(box, target)) target = box
    const mark = shownBox(parts(stop.marks), room)
    if (!same(mark, marked)) marked = mark
    written = workspace.active?.note.blank === false
  }
  function reachable(): HTMLElement[] {
    const acted = stop.does === 'read' ? [] : parts(stop.at).slice(0, 1)
    const within = acted.map((one) => one.querySelector<HTMLElement>(FOCUSES) ?? one.closest<HTMLElement>(FOCUSES))
    return [...within, ...(card?.querySelectorAll<HTMLElement>('button:enabled') ?? [])].filter((one) => one !== null)
  }
  function pressed(event: KeyboardEvent) {
    if (imeTook(event)) return
    const kept = (event.metaKey || event.ctrlKey) && !EDITS.has(event.key.toLowerCase())
    const [part] = pointing && !card?.contains(document.activeElement) ? parts(stop.marks ?? stop.at) : []
    const letter = part?.closest('[aria-keyshortcuts]')?.getAttribute('aria-keyshortcuts')
    const presses = part && (event.key === 'Enter' || event.key.toUpperCase() === letter)
    if (event.key !== 'Escape' && event.key !== 'Tab' && !presses && !kept) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Escape') end()
    if (presses && !event.repeat) part.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    if (event.key !== 'Tab') return
    const all = reachable()
    const from = all.findIndex((one) => one.contains(document.activeElement))
    all.at(event.shiftKey ? (from < 0 ? -1 : from - 1) : (from + 1) % all.length)?.focus()
  }
  onMount(() => {
    workspace.closePanel()
    workspace.closeRight()
    const before = workspace.active
    workspace.newTab()
    if (before?.path) workspace.close(before.id)
    void arrived()
    let frame = requestAnimationFrame(function again(time) {
      look(time)
      frame = requestAnimationFrame(again)
    })
    return () => cancelAnimationFrame(frame)
  })
  $effect(() => layer(true, end, undefined, null))
</script>

<svelte:window onkeydowncapture={pressed} />

<div class="guide" data-covers="all" transition:fade={{ duration: dur(210) }}>
  <div class="orden-scrim shade" data-theme="dark" style:clip-path={allBut(padded(target), RADIUS, room)}></div>
  <div
    class="spot"
    hidden={!target}
    style:left="{spot.x}px"
    style:top="{spot.y}px"
    style:width="{spot.width}px"
    style:height="{spot.height}px"
    style:border-radius="{RADIUS}px"
  ></div>
  {#if pointing && placed.side !== 'within'}
    <svg
      class="pointer"
      viewBox="0 0 24 24"
      aria-hidden="true"
      width={POINTER}
      height={POINTER}
      style:left="{pointer.left}px"
      style:top="{pointer.top}px"
      style:rotate="{TURNS[placed.side]}deg"
    >
      {#each ArrowUp as [tag, attrs], index (index)}
        <svelte:element this={tag} {...attrs} />
      {/each}
    </svg>
  {/if}
  <div
    class="card orden-layer"
    role="dialog"
    aria-labelledby="guide-text"
    bind:this={card}
    bind:offsetWidth={width}
    bind:offsetHeight={height}
    style:left="{placed.left}px"
    style:top="{placed.top}px"
  >
    <div class="text" id="guide-text" aria-live="polite">
      {#each stop.text as line (line)}
        <p>{line}</p>
      {/each}
    </div>
    <div class="foot">
      {#if !last}
        <button class="orden-button is-quiet skip" type="button" onclick={end}>Skip</button>
      {/if}
      {#if !pointing}
        <button class="orden-button next" type="button" disabled={stop.does === 'write' && !written} onclick={next}>
          {last || stop.does === 'write' ? 'Done' : 'Next'}
        </button>
      {/if}
    </div>
  </div>
</div>

<style>
  .guide {
    --scrim-z: var(--z-raised);
    position: fixed;
    inset: 0;
    z-index: var(--z-stage);
    pointer-events: none;
  }
  .shade,
  .card {
    pointer-events: auto;
  }
  .shade {
    transition: clip-path var(--dur-slow) var(--ease-settle);
  }
  .spot,
  .pointer,
  .card {
    position: absolute;
    transition: all var(--dur-slow) var(--ease-settle);
  }
  .spot {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
    transition-property: left, top, width, height;
  }
  .pointer {
    box-sizing: border-box;
    padding: var(--space-1);
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .card {
    width: min(20rem, calc(100% - 2 * var(--space-4)));
    padding: var(--space-4);
    transition-property: left, top;
  }
  .text {
    display: grid;
    gap: var(--space-2);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    line-height: 1.5;
  }
  p {
    margin: 0;
  }
  p:first-child:not(:last-child) {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .foot {
    display: flex;
    margin-top: var(--space-4);
  }
  .skip {
    margin-inline-start: calc(-1 * var(--space-4));
  }
  .next {
    margin-inline-start: auto;
  }
</style>
