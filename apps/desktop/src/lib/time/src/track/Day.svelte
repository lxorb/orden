<script lang="ts">
  import { untrack } from 'svelte'
  import { claims, goesBack, PUSH_MS, settleMs } from '../../../phone-kit/src/api'
  import { dur, midnightOf } from '../../../platform/src/api'
  import { stepped } from '../days'
  import DayBlocks from './DayBlocks.svelte'

  const {
    now,
    day,
    onday,
    onmanage,
  }: { now: number; day: number; onday: (day: number) => void; onmanage: () => void } = $props()
  const STRETCH = 0.25
  const today = $derived(midnightOf(now))
  let held = $state(untrack(() => day))
  let beside = $state<number | null>(null)
  let by = $state<-1 | 1>(1)
  let across = $state(0)
  let settle = $state(0)
  let wide = $state(0)
  let pager = $state<HTMLElement>()
  let landing: ReturnType<typeof setTimeout> | undefined
  const side = $derived(pager && getComputedStyle(pager).direction === 'rtl' ? -1 : 1)
  $effect(() => {
    const to = day
    untrack(() => {
      if (to !== held && to !== beside) slide(to)
    })
  })
  $effect(() => () => clearTimeout(landing))
  function land(to: number | null) {
    clearTimeout(landing)
    if (to !== null) held = to
    beside = null
    across = 0
    settle = 0
    if (to !== null) pager?.closest('[data-track-pane]')?.scrollTo({ top: 0 })
  }
  function moveTo(to: number | null, ms: number, then: () => void = () => land(to)) {
    clearTimeout(landing)
    settle = ms
    across = to === null ? 0 : -by * (wide || 1) * side
    if (!ms || !wide) then()
    else landing = setTimeout(then, ms)
  }
  function slide(to: number) {
    land(beside)
    by = to > held ? 1 : -1
    beside = to
    across = 0
    requestAnimationFrame(() => {
      if (beside === to) moveTo(to, dur(PUSH_MS))
    })
  }
  function follows(node: HTMLElement) {
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastAt = 0
    let speed = 0
    let state: 'maybe' | 'swipe' | null = null
    let target: number | null = null
    const start = (event: TouchEvent) => {
      const touch = event.touches.length === 1 ? event.touches[0] : undefined
      const from = event.target instanceof Element ? event.target : null
      if (!touch || from?.closest('input, textarea, select, [contenteditable], [data-no-swipe], [data-covers]')) return
      if (beside !== null) land(beside)
      startX = lastX = touch.clientX
      startY = touch.clientY
      lastAt = event.timeStamp
      speed = 0
      state = 'maybe'
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!state || !touch) return
      const dx = (touch.clientX - startX) * side
      if (state === 'maybe') {
        const said = claims(Math.abs(dx), touch.clientY - startY)
        if (said === 'scroll') state = null
        if (said !== 'swipe') return
        state = 'swipe'
        settle = 0
      }
      const elapsed = event.timeStamp - lastAt
      if (elapsed > 0) speed = ((touch.clientX - lastX) / elapsed) * side
      lastX = touch.clientX
      lastAt = event.timeStamp
      const toward = dx < 0 ? 1 : -1
      const next = stepped('day', held, toward)
      target = next <= today ? next : null
      by = toward
      beside = target
      across = (target === null ? dx * STRETCH : dx) * side
      event.preventDefault()
    }
    const end = () => {
      if (state !== 'swipe') {
        state = null
        return
      }
      state = null
      const moved = Math.abs(across)
      const goes = target !== null && goesBack(moved, wide, -by * speed)
      const to = goes ? target : null
      moveTo(to, dur(settleMs(moved, wide, goes)), () => {
        land(to)
        if (to !== null) onday(to)
      })
    }
    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('touchmove', move, { passive: false })
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', end)
    return {
      destroy() {
        node.removeEventListener('touchstart', start)
        node.removeEventListener('touchmove', move)
        node.removeEventListener('touchend', end)
        node.removeEventListener('touchcancel', end)
      },
    }
  }
</script>

<div class="pager" bind:this={pager} bind:clientWidth={wide} use:follows>
  <div
    class="track"
    style:transform={across ? `translateX(${across}px)` : undefined}
    style:transition={settle ? `transform ${settle}ms var(--ease-settle)` : undefined}
  >
    <div class="page" data-track-day={held}>
      <DayBlocks {now} day={held} {onmanage} />
    </div>
    {#if beside !== null}
      <div class="page beside" style:inset-inline-start="{by * wide}px" inert aria-hidden="true">
        <DayBlocks {now} day={beside} {onmanage} />
      </div>
    {/if}
  </div>
</div>

<style>
  .pager {
    flex: 1;
    min-height: 0;
    margin-inline: calc(-1 * var(--space-4));
    overflow-x: clip;
    touch-action: pan-y;
  }
  .track {
    position: relative;
  }
  .page {
    padding-inline: var(--space-4);
  }
  .beside {
    position: absolute;
    top: 0;
    width: 100%;
  }
</style>
