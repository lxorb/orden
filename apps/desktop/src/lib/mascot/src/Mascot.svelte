<script lang="ts">
  import { untrack } from 'svelte'
  import { dur, fade, stillness } from '../../platform/src/api'
  import { animate, MOVES } from './animate'
  import { drawn, isEye, LOOKS, type Drawn, type Face, type Mood } from './faces'

  const {
    mood,
    size = 40,
    label,
    endless = false,
  }: { mood: Mood; size?: number; label?: string; endless?: boolean } = $props()
  const PROPS = {
    zzz: ['M140 -22L151 -22L140 -11L151 -11', 'M155 -43L169 -43L155 -29L169 -29', 'M174 -68L191 -68L174 -51L191 -51'],
    question: ['M146 -40C146 -57 171 -57 171 -41C171 -29 158 -30 158 -17M158 -4L158 -3.9'],
    note: ['M162 -14L162 -52C166 -42 179 -44 176 -29M162 -14C162 -6 149 -4 149 -12C149 -20 162 -22 162 -14'],
    sparkle: [
      'M152 -62C154 -48 158 -44 172 -42C158 -40 154 -36 152 -22C150 -36 146 -40 132 -42C146 -44 150 -48 152 -62Z',
    ],
    wave: ['M152 52C172 36 186 10 188 -22'],
    sweat: ['M150 -44C152 -36 159 -32 159 -24C159 -12 141 -12 141 -24C141 -32 148 -36 150 -44Z'],
  }
  const look = $derived(LOOKS[mood])
  const half = $derived(look.rest.arms !== 'none' || look.rest.prop === 'wave' ? 230 : 150)
  let moving = $state.raw<{ now: Drawn; prop: Face['prop'] }>()
  const { now, prop } = $derived(moving ?? { now: drawn(look.rest), prop: look.rest.prop })
  let place: SVGSVGElement
  let visibility = $state<DocumentVisibilityState>('visible')
  let within = $state(false)
  const seen = $derived(within && visibility === 'visible')

  $effect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const watcher = new IntersectionObserver((entries) => (within = entries.at(-1)?.isIntersecting ?? false))
    watcher.observe(place)
    return () => watcher.disconnect()
  })
  $effect(() => {
    if (stillness()) moving = undefined
    else if (seen)
      return animate(look, (now, prop) => (moving = { now, prop }), {
        from: untrack(() => moving?.now),
        moves: endless ? Infinity : MOVES,
      })
    return undefined
  })
</script>

<svelte:document bind:visibilityState={visibility} />
<span
  class="mascot"
  class:seen
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  style:font-size="{size}px"
  style:--loops={endless ? 'infinite' : 1}
>
  <svg
    bind:this={place}
    viewBox="{-half} -50 {2 * half} 120"
    style:width="{half / 50}em"
    data-motion={look.motion}
    aria-hidden="true"
  >
    {#each now as part, at (at)}
      <g style:--at={at} transform={isEye(at) ? `translate(${(at - 2) * 62})` : undefined}>
        {#each part as d, i (i)}<path {d} class:ink={i === 2} />{/each}
      </g>
    {/each}
    {#if prop}
      <g class="prop {prop}" transition:fade={{ duration: dur(210) }}>
        {#each PROPS[prop] as d, at (at)}<path {d} style:--at={at} />{/each}
      </g>
    {/if}
  </svg>
</span>

<style>
  .mascot {
    display: inline-flex;
    color: var(--text-strong);
    animation: appear var(--dur-base) var(--ease-out) backwards;
  }
  svg {
    height: 1.2em;
    overflow: visible;
    fill: none;
    stroke: currentColor;
    stroke-width: 7;
    stroke-linecap: round;
    stroke-linejoin: round;
    transform-origin: 50% 80%;
  }
  .mascot:not(.seen),
  .mascot:not(.seen) * {
    animation-play-state: paused;
  }
  .ink {
    fill: currentColor;
    stroke: none;
  }
  [data-motion='bob'] {
    animation: bob 3.2s var(--ease-in-out) var(--loops);
  }
  [data-motion='tilt'] {
    animation: tilt 4.4s var(--ease-in-out) var(--loops);
  }
  [data-motion='wobble'] {
    animation: tilt 1.8s var(--ease-in-out) var(--loops);
  }
  [data-motion='pulse'] {
    animation: pulse 1.6s var(--ease-in-out) var(--loops);
  }
  [data-motion='shimmer'] > g {
    animation: dim 1.8s var(--ease-in-out) calc(var(--at) * 0.15s) var(--loops);
  }
  .prop {
    color: var(--muted);
    stroke-width: 5.5;
  }
  .prop > path {
    transform-box: fill-box;
    transform-origin: 50% 50%;
  }
  .zzz > path,
  .note > path {
    animation: rise 3.2s var(--ease-in-out) calc(var(--at) * 0.45s) var(--loops);
  }
  .question > path {
    animation: bob 2.6s var(--ease-in-out) var(--loops);
  }
  .sparkle,
  .wave {
    color: inherit;
    stroke-width: inherit;
  }
  .sparkle > path {
    fill: currentColor;
    animation: twinkle 1.3s var(--ease-in-out);
  }
  .wave > path {
    transform-origin: 0% 100%;
    animation: wave 2.4s var(--ease-in-out) var(--loops);
  }
  .sweat > path {
    fill: var(--accent);
    stroke: none;
    animation: drip 2.8s var(--ease-in-out) var(--loops);
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
  }
  @keyframes bob {
    50% {
      transform: translateY(-4%);
    }
  }
  @keyframes tilt {
    25% {
      transform: rotate(-3.5deg);
    }
    75% {
      transform: rotate(3.5deg);
    }
  }
  @keyframes pulse {
    15% {
      transform: scale(1.04);
    }
    30% {
      transform: scale(1);
    }
    45% {
      transform: scale(1.03);
    }
  }
  @keyframes dim {
    50% {
      opacity: 0.35;
    }
  }
  @keyframes rise {
    45% {
      opacity: 0;
      transform: translate(6px, -14px);
    }
    46% {
      opacity: 0;
      transform: translate(-6px, 14px);
    }
  }
  @keyframes twinkle {
    50% {
      transform: scale(1.2) rotate(45deg);
    }
  }
  @keyframes wave {
    10%,
    30% {
      transform: rotate(-14deg);
    }
    20% {
      transform: rotate(10deg);
    }
    40% {
      transform: rotate(0deg);
    }
  }
  @keyframes drip {
    55% {
      opacity: 0;
      transform: translateY(26px);
    }
    56% {
      opacity: 0;
      transform: translateY(-8px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .mascot,
    .mascot * {
      animation: none !important;
    }
  }
</style>
