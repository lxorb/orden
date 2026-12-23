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
  let awake = $state(false)
  later(() => (awake = true))
  function atRest<T>(now: () => T) {
    let kept = $state.raw(untrack(now))
    $effect.pre(() => {
      const one = now()
      if (!flying && awake) kept = one
    })
    return {
      get now() {
        return kept
      },
    }
  }
  function made<A, T>(first: T, ask: () => A | null, make: (asked: A) => Promise<T>) {
    let latest = $state.raw(first)
    $effect(() => {
      const asked = awake && !locked ? ask() : null
      if (asked === null) return
      let stale = false
      void make(asked).then((one) => {
        if (!stale) latest = one
      })
      return () => {
        stale = true
      }
    })
    return atRest(() => latest)
  }
  const { id } = untrack(() => tab)
  const html = made(
    keptReading(id),
    () => (how === 'reading' ? readingAsk(tab, height) : null),
    (asked) => readingOf(tab, asked),
  )
  const picture = made(
    keptPicture(id),
    () => (how === 'picture' ? pictureAsk(tab, width, height) : null),
    (asked) => pictureOf(tab, asked),
  )
  const screen = made(
    keptScreen(id),
    () => (how === 'scrollback' ? tab : null),
    (asked) => screenOf(asked),
  )
  const shot = atRest(() => (how === 'photograph' ? (webPages().of(tab.id).shot ?? face?.shot ?? null) : null))
  const kept = atRest(() => face)
  let decodedShot = $state<string | null>(null)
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
      <article class="page orden-write">{@html html.now}</article>
    </div>
  {:else if how === 'picture' && picture.now}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- the drawing as the plane module pictures it for embeds, its words escaped there -->
    <div class="picture">{@html picture.now}</div>
  {:else if how === 'scrollback' && screen.now}
    <pre class="screen">{screen.now.text}</pre>
  {:else if how === 'photograph' && shot.now}
    {@render mark()}
    <img
      class="shot"
      class:is-drawn={decodedShot === shot.now}
      src={shot.now}
      alt=""
      draggable="false"
      use:decoded={shot.now}
    />
  {:else if kept.now?.html}
    <div
      class="kept"
      style:width="{kept.now.w}px"
      style:height="{Math.max(kept.now.h, (kept.now.w * height) / Math.max(width, 1))}px"
      style:scale={width / Math.max(kept.now.w, 1)}
      use:drawn={kept.now}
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
