<script lang="ts">
  import { untrack } from 'svelte'
  import { addDays } from '@orden/markdown/days'
  import { caught } from '../../../ui-kit/src/api'
  import { SideSwipe } from '../../../phone-kit/src/api'
  import { dayOf } from '../../../platform/src/api'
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
  let wide = $state(0)
  let pager = $state<HTMLElement>()
  let track = $state<HTMLElement>()
  const side = $derived(pager && getComputedStyle(pager).direction === 'rtl' ? -1 : 1)
  const swipe = new SideSwipe<string>(
    () => ({ wide, side }),
    () => {
      const across = track ? caught(track).x * side : 0
      swipe.land()
      return across < 0 && held >= today ? across / STRETCH : across
    },
    (to) => {
      const across = Math.max(-wide, Math.min(wide, to))
      const next = addDays(held, across < 0 ? 1 : -1)
      return next <= today ? { across, beside: next } : { across: across * STRETCH, beside: null }
    },
    (to) => {
      held = to
      if (to !== day) onday(to)
    },
  )
  const beside = $derived(swipe.at?.beside ?? null)
  const going = $derived(swipe.at?.settles?.to ?? held)
  const across = $derived((swipe.at?.across ?? 0) * side)
  const settle = $derived(swipe.at?.settles?.ms ?? 0)
  $effect(() => {
    const to = day
    untrack(() => {
      if (to === going) return
      held = going
      swipe.slide(to, to > held ? -1 : 1)
    })
  })
  function takes(_node: HTMLElement, from: Element): boolean {
    return !from.closest('input, textarea, select, [contenteditable], [data-no-swipe], [data-covers]')
  }
</script>

<div class="pager" bind:this={pager} bind:clientWidth={wide} use:swipe.follows={takes}>
  <div
    bind:this={track}
    class="track"
    style:transform={across ? `translateX(${across}px)` : undefined}
    style:transition={settle ? `transform ${settle}ms var(--ease-settle)` : undefined}
  >
    {#each beside === null ? [held] : [held, beside].sort() as one (one)}
      <div
        class="page"
        class:beside={one !== held}
        style:inset-inline-start={one === held ? undefined : `${one > held ? wide : -wide}px`}
        inert={one !== going}
        aria-hidden={one === going ? undefined : 'true'}
        data-track-day={one === going ? one : undefined}
      >
        <DayBlocks {now} day={one} lands={one === held && swipe.at === null} {onmanage} />
      </div>
    {/each}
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
