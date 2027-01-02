<script lang="ts">
  import { type Snippet, untrack } from 'svelte'
  import { whenQuiet } from '../../platform/src/api'
  import { follows as gesture } from '../../ui-kit/src/api'

  interface Sides {
    before: string | null
    after: string | null
  }
  interface Props {
    id: string
    chats: readonly { id: string }[]
    open: (id: string) => Promise<unknown>
    children: Snippet
    near: Snippet<[string]>
  }
  const { id, chats, open, children, near }: Props = $props()
  const LEFT_ALONE = 140
  let box = $state<HTMLElement>()
  let here = $state<HTMLElement>()
  let width = $state(0)
  let pressed = $state(false)
  let touching = false
  let swipe = $state.raw<{ id: string; sides: Sides; to: 'before' | 'after' } | null>(null)
  const quiet = whenQuiet(() => void rested(), LEFT_ALONE)
  const now = $derived.by((): Sides => {
    const at = chats.findIndex((one) => one.id === id)
    return { before: chats[at - 1]?.id ?? null, after: at < 0 ? null : (chats[at + 1]?.id ?? null) }
  })
  const sides = $derived(swipe?.id === id ? swipe.sides : now)
  const shut = $derived(pressed && !swipe)
  const follows = (..._values: unknown[]) => undefined
  const off = () => (box && here ? box.scrollLeft - here.offsetLeft : 0)
  function glide(pages: number) {
    if (box && here) box.scrollTo({ left: here.offsetLeft + pages * here.offsetWidth, behavior: 'smooth' })
  }
  $effect(() => {
    follows(id, now.before, width, shut)
    if (untrack(() => swipe?.id !== id)) {
      swipe = null
      if (box && here) box.scrollLeft = here.offsetLeft
    }
  })
  $effect(() => () => quiet.cancel())
  function onscroll() {
    const by = off()
    const to = by < 0 ? 'before' : 'after'
    if (Math.abs(by) > 1 && swipe?.to !== to) swipe = { id, sides, to }
    stillAsked()
  }
  function stillAsked() {
    if (box && !('onscrollend' in box) && !touching) quiet()
  }
  const finger = {
    passive: true,
    takes: () => {
      touching = true
      quiet.cancel()
      return () => 'waits' as const
    },
    over: () => {
      touching = false
      stillAsked()
    },
  }
  function pointed({ pointerType, buttons }: MouseEvent & { pointerType?: string }) {
    pressed = pointerType === 'mouse' && buttons !== 0
  }
  function keyed({ type, key }: KeyboardEvent) {
    pressed = type === 'keydown' && /^Arrow(Left|Right)$/.test(key)
  }
  async function rested() {
    const going = swipe
    if (!going || !here) return
    const by = off()
    const pages = Math.round(by / here.offsetWidth)
    if (Math.abs(by - pages * here.offsetWidth) > 1) {
      glide(pages)
      return
    }
    const next = pages ? going.sides[pages < 0 ? 'before' : 'after'] : null
    if (next !== null && chats.some((one) => one.id === next)) await open(next)
    if (swipe !== going) return
    swipe = null
    if (pages) glide(0)
  }
</script>

<svelte:window
  onpointerdowncapture={pointed}
  onpointermovecapture={pointed}
  onclickcapture={pointed}
  onauxclickcapture={pointed}
  ondragentercapture={() => (pressed = true)}
  onkeydowncapture={keyed}
  onkeyupcapture={keyed}
/>

{#snippet beside(side: 'before' | 'after')}
  {@const one = sides[side]}
  {#if one !== null}
    <div class="page" inert>
      {#if swipe?.to === side}{@render near(one)}{/if}
    </div>
  {/if}
{/snippet}

<div
  class="sideways"
  class:shut
  data-turns-pages
  tabindex="-1"
  bind:this={box}
  bind:clientWidth={width}
  {onscroll}
  {@attach (node: HTMLElement) => gesture(node, finger).destroy}
  onscrollend={() => void rested()}
>
  {@render beside('before')}
  <div class="page" bind:this={here}>{@render children()}</div>
  {@render beside('after')}
</div>

<style>
  .sideways {
    flex: 1;
    display: flex;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
  }
  .sideways::-webkit-scrollbar {
    display: none;
  }
  .sideways::before,
  .sideways::after {
    content: '';
    flex: none;
    width: var(--space-7);
  }
  .shut::before,
  .shut::after,
  .shut > [inert] {
    display: none;
  }
  .page {
    flex: 0 0 100%;
    min-width: 0;
    position: relative;
    display: flex;
    flex-direction: column;
    scroll-snap-align: start;
    scroll-snap-stop: always;
  }
</style>
