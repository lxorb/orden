<script lang="ts" generics="T extends string | number | boolean | object">
  import type { Snippet } from 'svelte'
  import { atBackEdge, BackLayer, caught } from '../../ui-kit/src/api'
  import { keepsTouch, PUSH_MS, pushed, UNDER_SHIFT } from './push'
  import { SideSwipe } from './side-swipe.svelte'

  const {
    shown,
    onback,
    under,
    over,
    name = '',
  }: {
    shown: T | null
    onback: () => void
    under: Snippet
    over: Snippet<[T]>
    name?: string
  } = $props()
  let held = $state<T | null>(null)
  let host = $state<HTMLElement | null>(null)
  let page = $state<HTMLElement | null>(null)
  let wide = $state(0)
  let swiped = $state(false)
  const side = $derived(host && getComputedStyle(host).direction === 'rtl' ? -1 : 1)
  const swipe = new SideSwipe<true>(
    () => ({ wide, side }),
    () => (page ? caught(page).x * side : 0) + (goes ? wide : 0),
    (across, begun) => (begun || across > 0 ? { across: Math.max(0, Math.min(wide, across)), beside: true } : null),
    () => {
      swiped = true
      onback()
    },
  )
  $effect.pre(() => {
    if (shown !== null) {
      held = shown
      swiped = false
    }
    swipe.stop()
  })
  const drag = $derived(swipe.at)
  const settle = $derived(drag?.settles?.ms ?? 0)
  const goes: boolean = $derived(!!drag?.settles?.to)
  const covered = $derived(drag ? 1 - drag.across / Math.max(1, wide) : shown === null ? 0 : 1)
  function takes(node: HTMLElement, from: Element, { clientX, clientY }: Touch): boolean {
    if (from.closest('[data-push-over]') !== node) return false
    if (node.contains(from.closest('[data-covers]'))) return false
    return !keepsTouch(document.elementFromPoint(clientX, clientY), node, atBackEdge(clientX, side))
  }
</script>

<div class="stack" bind:this={host} bind:clientWidth={wide} data-push-stack={name || undefined}>
  <div
    class="under"
    class:moving={drag !== null && settle === 0}
    style:transform={covered === 0 ? undefined : `translateX(${-UNDER_SHIFT * 100 * covered * side}%)`}
    style:transition-duration={settle ? `${settle}ms` : undefined}
    style:transition-timing-function={settle ? 'var(--ease-settle)' : undefined}
    inert={shown !== null && !goes}
    aria-hidden={shown !== null && !goes ? 'true' : undefined}
  >
    {@render under()}
    <div class="shade" style:opacity={covered} aria-hidden="true"></div>
  </div>
  <BackLayer open={shown !== null} {onback}>
    {#if shown !== null && held !== null}
      <div
        bind:this={page}
        class="over"
        class:moving={drag !== null && settle === 0}
        class:rtl={side === -1}
        style:transform={drag ? `translateX(${drag.across * side}px)` : undefined}
        style:transition-duration={settle ? `${settle}ms` : undefined}
        transition:pushed={{ ms: swiped ? 0 : PUSH_MS }}
        use:swipe.follows={takes}
        data-push-over
        data-pushed={name || undefined}
      >
        {@render over(held)}
      </div>
    {/if}
  </BackLayer>
</div>

<style>
  .stack {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: clip;
    isolation: isolate;
  }
  .under,
  .over {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .under {
    transition: transform var(--dur-base) var(--ease-out);
  }
  .shade {
    position: absolute;
    inset: 0;
    z-index: var(--z-drawn);
    background: var(--push-shade);
    pointer-events: none;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  .under.moving,
  .under.moving .shade,
  .over.moving {
    transition: none;
  }
  .over {
    z-index: var(--z-raised);
    box-shadow: var(--push-shadow);
    transition-property: transform;
    transition-timing-function: var(--ease-settle);
  }
  .over.rtl {
    box-shadow: var(--push-shadow-rtl);
  }
</style>
