<script lang="ts" generics="T extends string | number | boolean | object">
  import type { Snippet } from 'svelte'
  import { dur } from '../../platform/src/api'
  import { atBackEdge } from '../../ui-kit/src/api'
  import { claims, easeOut, goesBack, keepsTouch, PUSH_MS, settleMs, UNDER_SHIFT } from './push'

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
  let dragged = $state<number | null>(null)
  let settle = $state(0)
  let swiped = false
  let ending: ReturnType<typeof setTimeout> | undefined
  $effect.pre(() => {
    if (shown === null) return
    held = shown
    swiped = false
  })
  const side = $derived(host && getComputedStyle(host).direction === 'rtl' ? -1 : 1)
  const covered = $derived(dragged === null ? (shown === null ? 0 : 1) : 1 - dragged / Math.max(1, wide))
  function pushed(_node: Element) {
    return {
      duration: dur(swiped ? 0 : PUSH_MS),
      easing: easeOut,
      css: (_t: number, u: number) => `transform: translateX(${u * 100 * side}%)`,
    }
  }
  function follows(node: HTMLElement) {
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastAt = 0
    let speed = 0
    let state: 'maybe' | 'swipe' | null = null
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 1 || dragged !== null) return
      const from = event.target instanceof Element ? event.target : null
      if (from?.closest('[data-push-over]') !== node || node.contains(from.closest('[data-covers]'))) return
      const touch = event.touches[0]
      if (!touch) return
      const under = document.elementFromPoint(touch.clientX, touch.clientY)
      if (keepsTouch(under, node, atBackEdge(touch.clientX, side))) return
      startX = lastX = touch.clientX
      startY = touch.clientY
      lastAt = event.timeStamp
      speed = 0
      state = 'maybe'
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!state || !touch) return
      const across = (touch.clientX - startX) * side
      if (state === 'maybe') {
        const said = claims(across, touch.clientY - startY)
        if (said === 'scroll') state = null
        if (said !== 'swipe') return
        state = 'swipe'
        clearTimeout(ending)
        settle = 0
      }
      const elapsed = event.timeStamp - lastAt
      if (elapsed > 0) speed = ((touch.clientX - lastX) / elapsed) * side
      lastX = touch.clientX
      lastAt = event.timeStamp
      dragged = Math.max(0, Math.min(wide, across))
      event.preventDefault()
    }
    const end = () => {
      if (state !== 'swipe' || dragged === null) {
        state = null
        return
      }
      state = null
      const back = goesBack(dragged, wide, speed)
      settle = dur(settleMs(dragged, wide, back))
      dragged = back ? wide : 0
      ending = setTimeout(() => {
        settle = 0
        if (back) {
          swiped = true
          onback()
        }
        dragged = null
      }, settle)
    }
    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('touchmove', move, { passive: false })
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', end)
    return {
      destroy() {
        clearTimeout(ending)
        node.removeEventListener('touchstart', start)
        node.removeEventListener('touchmove', move)
        node.removeEventListener('touchend', end)
        node.removeEventListener('touchcancel', end)
      },
    }
  }
</script>

<div class="stack" bind:this={host} bind:clientWidth={wide} data-push-stack={name || undefined}>
  <div
    class="under"
    class:moving={dragged !== null && settle === 0}
    style:transform={covered === 0 ? undefined : `translateX(${-UNDER_SHIFT * 100 * covered * side}%)`}
    style:transition-duration={settle ? `${settle}ms` : undefined}
    style:transition-timing-function={settle ? 'var(--ease-settle)' : undefined}
    inert={shown !== null}
    aria-hidden={shown !== null ? 'true' : undefined}
  >
    {@render under()}
    <div class="shade" style:opacity={covered} aria-hidden="true"></div>
  </div>
  {#if shown !== null && held !== null}
    <div
      class="over"
      class:moving={dragged !== null && settle === 0}
      class:rtl={side === -1}
      style:transform={dragged === null ? undefined : `translateX(${dragged * side}px)`}
      style:transition-duration={settle ? `${settle}ms` : undefined}
      transition:pushed
      use:follows
      data-push-over
      data-pushed={name || undefined}
    >
      {@render over(held)}
    </div>
  {/if}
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
