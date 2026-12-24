<script lang="ts">
  import { untrack } from 'svelte'
  import { addDays } from '@orden/bases/dates'
  import { claims, goesBack, PUSH_MS, settleMs } from '../../../phone-kit/src/api'
  import { dayOf, dur } from '../../../platform/src/api'
  import { type Follow, follows } from '../../../ui-kit/src/api'
  import DayBlocks from './DayBlocks.svelte'

  const {
    now,
    day,
    onday,
    onmanage,
  }: { now: number; day: string; onday: (day: string) => void; onmanage: () => void } = $props()
  const STRETCH = 0.25
  const today = $derived(dayOf(now))
  let held = $state(untrack(() => day))
  let beside = $state<string | null>(null)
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
  function land(to: string | null) {
    clearTimeout(landing)
    if (to !== null) held = to
    beside = null
    across = 0
    settle = 0
  }
  function moveTo(to: string | null, ms: number, then: () => void = () => land(to)) {
    clearTimeout(landing)
    settle = ms
    across = to === null ? 0 : -by * (wide || 1) * side
    if (!ms || !wide) then()
    else landing = setTimeout(then, ms)
  }
  function slide(to: string) {
    land(beside)
    by = to > held ? 1 : -1
    beside = to
    across = 0
    requestAnimationFrame(() => {
      if (beside === to) moveTo(to, dur(PUSH_MS))
    })
  }
  const turns: Follow = {
    takes: ({ target }) =>
      !(
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable], [data-no-swipe], [data-covers]')
      ),
    claims: (dx, dy) => claims(Math.abs(dx), dy),
    begin() {
      if (beside !== null) land(beside)
      settle = 0
      const go = (to: string | null) =>
        moveTo(to, dur(settleMs(Math.abs(across), wide, to !== null)), () => {
          land(to)
          if (to !== null) onday(to)
        })
      return {
        move(moved) {
          const dx = moved * side
          by = dx < 0 ? 1 : -1
          const next = addDays(held, by)
          beside = next <= today ? next : null
          across = (beside === null ? dx * STRETCH : dx) * side
        },
        drop: ({ x }) => go(goesBack(Math.abs(across), wide, -by * x * side) ? beside : null),
        undone: () => go(null),
      }
    },
  }
</script>

<div class="pager" bind:this={pager} bind:clientWidth={wide} use:follows={turns}>
  <div
    class="track"
    style:transform={across ? `translateX(${across}px)` : undefined}
    style:transition={settle ? `transform ${settle}ms var(--ease-settle)` : undefined}
  >
    <div class="page" data-track-day={held}>
      <DayBlocks {now} day={held} lands {onmanage} />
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
