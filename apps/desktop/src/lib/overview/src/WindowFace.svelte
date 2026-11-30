<script lang="ts">
  import { untrack } from 'svelte'
  import { noteBehind, protection } from '../../protect/src/api'
  import { TabMark } from '../../marks/src/api'
  import { webPages } from '@orden/contracts'
  import type { Tab } from '../../documents/src/api'
  import { TAB_KINDS } from '../../tab-kinds/src/api'
  import { drawInto, type Face } from './faces'
  import { scrolledBack } from './mirror'
  import { later } from './later'
  import {
    keptPicture,
    keptReading,
    keptScreen,
    pictureAsk,
    pictureOf,
    readingAsk,
    readingOf,
    screenOf,
    sized,
  } from './warm'

  const {
    tab,
    face,
    width,
    height,
    flying = false,
    live = false,
  }: {
    tab: Tab
    face: Face | null
    width: number
    height: number
    flying?: boolean
    live?: boolean
  } = $props()
  const how = $derived(TAB_KINDS[tab.kind].preview)
  const locked = $derived(protection.locked(noteBehind(tab)))
  $effect(() => sized(tab.id, width, height))
  const reading = $derived(how === 'reading' && !locked ? readingAsk(tab, height) : null)
  let awake = $state(false)
  later(() => (awake = true))
  const first = untrack(() => ({
    reading: keptReading(tab.id),
    picture: keptPicture(tab.id),
    screen: keptScreen(tab.id),
    shot: TAB_KINDS[tab.kind].preview === 'photograph' ? (webPages().of(tab.id).shot ?? face?.shot ?? null) : null,
    face,
  }))
  let made = $state(first.reading)
  $effect(() => {
    const asked = reading
    if (!asked || !awake) return
    let stale = false
    void readingOf(tab, asked).then((html) => {
      if (!stale) made = html
    })
    return () => {
      stale = true
    }
  })
  let html = $state(first.reading)
  $effect.pre(() => {
    const now = made
    if (!flying && awake) html = now
  })
  const latestShot = $derived(how === 'photograph' ? (webPages().of(tab.id).shot ?? face?.shot ?? null) : null)
  let shot = $state<string | null>(first.shot)
  $effect.pre(() => {
    const now = latestShot
    if (!flying && awake) shot = now
  })
  let decodedShot = $state<string | null>(null)
  let kept = $state.raw<Face | null>(first.face)
  $effect.pre(() => {
    const now = face
    if (!flying && awake) kept = now
  })
  let readScreen = $state.raw<{ text: string; cols: number } | null>(first.screen)
  $effect(() => {
    if (how !== 'scrollback' || locked || !awake) return
    let stale = false
    void screenOf(tab).then((one) => {
      if (!stale) readScreen = one
    })
    return () => {
      stale = true
    }
  })
  let screen = $state.raw<{ text: string; cols: number } | null>(first.screen)
  $effect.pre(() => {
    const now = readScreen
    if (!flying && awake) screen = now
  })
  function drawn(node: HTMLElement, kept: Face) {
    const draw = (one: Face) => {
      if (one.html) drawInto(node, one.html)
      requestAnimationFrame(() => scrolledBack(node))
    }
    draw(kept)
    return { update: draw }
  }
  function decoded(node: HTMLImageElement, shot: string) {
    const decode = (one: string) => {
      const done = typeof node.decode === 'function' ? node.decode().then(() => one) : Promise.resolve(one)
      void done.then(
        (seen) => {
          if (seen === shot) decodedShot = seen
        },
        () => undefined,
      )
    }
    decode(shot)
    return { update: decode }
  }
  const whence = $derived.by(() => {
    if (tab.kind === 'web') {
      try {
        return new URL(webPages().of(tab.id).url ?? '').host
      } catch {
        return ''
      }
    }
    const path = tab.path ?? ''
    return path.slice(0, path.lastIndexOf('/')).replace(/^\//, '')
  })
  const pictured = $derived(how === 'picture' && !locked ? pictureAsk(tab, width, height) : null)
  let picture = $state(first.picture)
  $effect(() => {
    const asked = pictured
    if (!asked || !awake) return
    let stale = false
    void pictureOf(tab, asked).then((svg) => {
      if (!stale) picture = svg
    })
    return () => {
      stale = true
    }
  })
  let shownPicture = $state(first.picture)
  $effect.pre(() => {
    const now = picture
    if (!flying && awake) shownPicture = now
  })
</script>

{#snippet mark()}
  <div class="mark">
    <span class="big"><TabMark {tab} /></span>
    <span class="name">{tab.shown}</span>
    {#if whence}<span class="whence">{whence}</span>{/if}
  </div>
{/snippet}

<div class="face" style:width="{width}px" style:height="{height}px">
  {#if locked || how === 'mark'}
    {@render mark()}
  {:else if how === 'reading'}
    <div class="read">
      <div class="title" dir="auto"><span class="title-mark"><TabMark {tab} /></span>{tab.shown}</div>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the note's own words, rendered by the same renderer the reading view uses, under the same trust -->
      <article class="page orden-write">{@html html}</article>
    </div>
  {:else if how === 'picture' && shownPicture}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- the drawing as the plane module pictures it for embeds, its words escaped there -->
    <div class="picture">{@html shownPicture}</div>
  {:else if how === 'scrollback' && screen}
    <pre class="screen">{screen.text}</pre>
  {:else if how === 'photograph' && shot}
    {@render mark()}
    <img class="shot" class:is-drawn={decodedShot === shot} src={shot} alt="" draggable="false" use:decoded={shot} />
  {:else if kept?.html}
    <div
      class="kept"
      style:width="{kept.w}px"
      style:height="{Math.max(kept.h, (kept.w * height) / Math.max(width, 1))}px"
      style:scale={width / Math.max(kept.w, 1)}
      use:drawn={kept}
    ></div>
  {:else if live}
    <div class="clear"></div>
  {:else}
    {@render mark()}
  {/if}
</div>

<style>
  .face {
    position: relative;
    overflow: hidden;
    background: var(--content-ground, var(--bg));
    pointer-events: none;
  }
  .face:has(> .clear) {
    background: transparent;
  }
  .read {
    height: 100%;
    overflow: hidden;
    padding: var(--space-4) var(--space-5) 0;
    mask-image: linear-gradient(to bottom, #000 calc(100% - var(--space-7)), transparent);
  }
  .picture {
    height: 100%;
  }
  .picture > :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }
  .title {
    display: -webkit-box;
    margin: 0 0 var(--space-3);
    overflow: hidden;
    color: var(--text-strong);
    font-size: calc(1.45 * var(--text-base));
    font-weight: var(--weight-strong);
    line-height: 1.25;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .title-mark {
    display: inline-flex;
    margin-inline-end: var(--space-2);
    color: var(--muted);
    font-size: var(--text-base);
    vertical-align: middle;
  }
  .page:global(:is(#write, .orden-write)) {
    max-width: none;
    margin: 0;
    padding: 0;
  }
  .page:global(:is(#write, .orden-write)) :global(:is(h1, h2, h3, h4, h5, h6)) {
    margin: 0.8em 0 0.3em;
    font-size: 1.15em;
  }
  .page:global(:is(#write, .orden-write)) > :global(:first-child) {
    margin-top: 0;
  }
  .kept {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    overflow: hidden;
  }
  .kept > :global(*) {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
  }
  .screen {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    height: 100%;
    margin: 0;
    padding: var(--space-3) var(--space-4);
    overflow: hidden;
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--text-row);
    line-height: 1.35;
    white-space: pre;
  }
  .shot {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    opacity: 0;
    object-fit: cover;
    object-position: top;
  }
  .shot.is-drawn {
    opacity: 1;
  }
  .mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    height: 100%;
    color: var(--muted);
    font-size: calc(2.4 * var(--text-base));
  }
  .big {
    display: flex;
    scale: 4;
    margin-bottom: var(--space-6);
  }
  .whence {
    max-width: 80%;
    overflow: hidden;
    color: var(--faint, var(--muted));
    font-size: calc(1.5 * var(--text-base));
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    max-width: 80%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
