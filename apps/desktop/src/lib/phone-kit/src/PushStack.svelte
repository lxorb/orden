<script lang="ts" generics="T extends string | number | boolean | object">
  import type { Snippet } from 'svelte'
  import { dur } from '../../platform/src/api'
  import { atBackEdge, BackLayer } from '../../ui-kit/src/api'
  import { claims, goesBack, keepsTouch, PUSH_MS, pushed, settleMs, UNDER_SHIFT } from './push'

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
  let wide = $state(0)
  let finger: { startX: number; startY: number; lastX: number; lastAt: number; speed: number } | null = null
  let drag = $state.raw<{ across: number; settles?: { back: boolean; ms: number } } | null>(null)
  let swiped = false
  function letGo() {
    finger = null
    drag = null
  }
  $effect.pre(() => {
    if (shown !== null) {
      held = shown
      swiped = false
    }
    letGo()
  })
  $effect(() => {
    const settles = drag?.settles
    if (!settles) return
    const settled = setTimeout(() => {
      letGo()
      if (!settles.back) return
      swiped = true
      onback()
    }, settles.ms)
    return () => clearTimeout(settled)
  })
  const settle = $derived(drag?.settles?.ms ?? 0)
  const side = $derived(host && getComputedStyle(host).direction === 'rtl' ? -1 : 1)
  const covered = $derived(drag ? 1 - drag.across / Math.max(1, wide) : shown === null ? 0 : 1)
  function follows(node: HTMLElement) {
    node.addEventListener('touchstart', (event) => start(node, event), { passive: true })
    node.addEventListener('touchmove', move, { passive: false })
  }
  function start(node: HTMLElement, event: TouchEvent) {
    if (event.touches.length !== 1 || drag?.settles) return
    letGo()
    const from = event.target instanceof Element ? event.target : null
    if (from?.closest('[data-push-over]') !== node || node.contains(from.closest('[data-covers]'))) return
    const touch = event.touches[0]
    if (!touch) return
    const under = document.elementFromPoint(touch.clientX, touch.clientY)
    if (keepsTouch(under, node, atBackEdge(touch.clientX, side))) return
    finger = { startX: touch.clientX, startY: touch.clientY, lastX: touch.clientX, lastAt: event.timeStamp, speed: 0 }
    from.addEventListener('touchend', end)
    from.addEventListener('touchcancel', end)
  }
  function move(event: TouchEvent) {
    const touch = event.touches[0]
    if (!finger || !touch) return
    const across = (touch.clientX - finger.startX) * side
    if (!drag) {
      const said = claims(across, touch.clientY - finger.startY)
      if (said !== 'swipe') {
        if (said === 'scroll') finger = null
        return
      }
    }
    const elapsed = event.timeStamp - finger.lastAt
    if (elapsed > 0) finger.speed = ((touch.clientX - finger.lastX) / elapsed) * side
    finger.lastX = touch.clientX
    finger.lastAt = event.timeStamp
    drag = { across: Math.max(0, Math.min(wide, across)) }
    event.preventDefault()
  }
  function end(event: Event) {
    if (finger && drag) {
      const back = event.type === 'touchend' && goesBack(drag.across, wide, finger.speed)
      drag = { across: back ? wide : 0, settles: { back, ms: dur(settleMs(drag.across, wide, back)) } }
    }
    finger = null
  }
</script>

<div class="stack" bind:this={host} bind:clientWidth={wide} data-push-stack={name || undefined}>
  <div
    class="under"
    class:moving={drag !== null && settle === 0}
    style:transform={covered === 0 ? undefined : `translateX(${-UNDER_SHIFT * 100 * covered * side}%)`}
    style:transition-duration={settle ? `${settle}ms` : undefined}
    style:transition-timing-function={settle ? 'var(--ease-settle)' : undefined}
    inert={shown !== null}
    aria-hidden={shown !== null ? 'true' : undefined}
  >
    {@render under()}
    <div class="shade" style:opacity={covered} aria-hidden="true"></div>
  </div>
  <BackLayer open={shown !== null} {onback}>
    {#if shown !== null && held !== null}
      <div
        class="over"
        class:moving={drag !== null && settle === 0}
        class:rtl={side === -1}
        style:transform={drag ? `translateX(${drag.across * side}px)` : undefined}
        style:transition-duration={settle ? `${settle}ms` : undefined}
        transition:pushed={{ ms: swiped ? 0 : PUSH_MS }}
        use:follows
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
