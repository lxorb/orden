<script lang="ts">
  import ChevronLeft from 'lucide/dist/esm/icons/chevron-left.mjs'
  import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs'
  import Download from 'lucide/dist/esm/icons/download.mjs'
  import X from 'lucide/dist/esm/icons/x.mjs'
  import type { LargePicture, Source } from '@orden/contracts'
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { fade, LAYER, scale } from '../../platform/src/api'
  import { drags, type Grip, layer, longPress, menu } from '../../ui-kit/src/api'
  import { copyPicture, copyPictureRow } from './copy-picture'
  import Glyph from './Glyph.svelte'
  import { trap } from './trap'

  const {
    source,
    pictures,
    start,
    onclose,
  }: { source: Source; pictures: readonly LargePicture[]; start: number; onclose: () => void } = $props()
  let index = $state(untrack(() => start))
  let root = $state<HTMLElement>()
  let image = $state<HTMLImageElement>()
  let zooms = $state(false)
  let actual = $state(false)
  const picture = $derived(pictures[index])
  const copies = $derived(picture?.film ? null : picture?.url)
  const barred = $derived(pictures.length > 1 || !!picture?.save)
  $effect(() => layer({ source, drawn: () => [root] }, true, onclose))
  const fits = () =>
    !image || (image.naturalWidth <= image.clientWidth + 1 && image.naturalHeight <= image.clientHeight + 1)
  function go(by: number) {
    if (!pictures[index + by]) return
    index += by
    actual = zooms = false
    root?.focus()
  }
  function pressed() {
    if (actual) actual = false
    else if (fits()) onclose()
    else actual = true
  }
  function show(event: MouseEvent) {
    const save = picture?.save
    const rows = [
      ...(copies ? [copyPictureRow(copies)] : []),
      ...(save ? [{ label: 'Save', icon: Download, run: () => save() }] : []),
    ]
    menu.show(source, event, rows, { opener: root ?? null })
  }
  function copy(event: ClipboardEvent) {
    if (!copies || !root?.contains(document.activeElement)) return
    event.preventDefault()
    event.stopPropagation()
    void copyPicture(copies)
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowRight') go(1)
    else if (event.key === 'ArrowLeft') go(-1)
    else return
    event.preventDefault()
  }
  const turns: Grip = {
    slop: 8,
    along: 'x',
    takes: ({ target }) => pictures.length > 1 && !actual && !(target instanceof HTMLVideoElement),
    lift: (down) => ({
      move: () => undefined,
      drop({ clientX }) {
        const moved = clientX - down.clientX
        if (Math.abs(moved) > 60) go(moved < 0 ? 1 : -1)
      },
      undone: () => undefined,
    }),
  }
</script>

<svelte:window oncopycapture={copy} />

{#if picture}
  <div
    class="orden-full lightbox"
    class:actual
    data-covers="all"
    data-lands
    role="dialog"
    aria-modal="true"
    aria-label={picture.name || 'Picture'}
    tabindex="-1"
    bind:this={root}
    use:trap
    use:longPress={show}
    oncontextmenu={show}
    onkeydown={onKey}
    onclick={(event) => {
      if (!(event.target instanceof Element && event.target.closest('button, video'))) onclose()
    }}
    transition:fade|global={{ duration: LAYER.fade }}
  >
    <div class="stage">
      {#key index}
        <figure use:drags={turns} in:scale|global={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}>
          {#if picture.film}
            <video src={picture.url} controls autoplay><track kind="captions" /></video>
          {:else}
            <button
              type="button"
              class="orden-shade picture"
              class:zooms
              aria-label={picture.name || 'Picture'}
              onclick={pressed}
            >
              <img
                src={picture.url}
                alt={picture.name}
                draggable="false"
                bind:this={image}
                onload={() => (zooms = !fits())}
                style:background-image={picture.preview ? `url("${picture.preview}")` : undefined}
              />
            </button>
          {/if}
          {#if picture.name}<figcaption>{picture.name}</figcaption>{/if}
        </figure>
      {/key}
    </div>
    {#if barred}
      <div class="bar">
        {#if pictures.length > 1}
          <span class="count">{index + 1} / {pictures.length}</span>
        {/if}
        {#if picture.save}
          <button type="button" class="orden-glyph" aria-label="Save" title="Save" onclick={picture.save}
            ><Glyph node={Download} /></button
          >
        {/if}
        <button type="button" class="orden-glyph" aria-label="Close" onclick={onclose}><Glyph node={X} /></button>
      </div>
    {/if}
    {#if index > 0}
      <button type="button" class="orden-glyph side left" aria-label="Previous" onclick={() => go(-1)}
        ><Glyph node={ChevronLeft} /></button
      >
    {/if}
    {#if index < pictures.length - 1}
      <button type="button" class="orden-glyph side right" aria-label="Next" onclick={() => go(1)}
        ><Glyph node={ChevronRight} /></button
      >
    {/if}
  </div>
{/if}

<style>
  .lightbox {
    z-index: var(--z-lightbox);
    background: color-mix(in srgb, var(--bg) 88%, transparent);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
    outline: none;
    cursor: zoom-out;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .stage {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: var(--space-6);
  }
  .actual .stage {
    place-items: start;
    overflow: auto;
  }
  figure {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    width: 100%;
    margin: 0;
    touch-action: pan-y;
  }
  .actual figure {
    width: auto;
    touch-action: pan-x pan-y;
  }
  .picture {
    width: 100%;
    padding: 0;
    border: none;
    background: none;
    cursor: default;
    pointer-events: none;
  }
  .picture:focus-visible {
    outline: none;
  }
  :global(:root:not([data-pointing])) .picture:focus-visible img {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }
  .picture.zooms {
    cursor: zoom-in;
  }
  .actual .picture {
    width: auto;
    cursor: zoom-out;
  }
  img,
  video {
    display: block;
    max-width: 100%;
    max-height: 86vh;
    margin-inline: auto;
    pointer-events: auto;
    border-radius: var(--radius-md);
    background-size: cover;
    box-shadow: var(--shadow-lg);
  }
  .actual img {
    max-width: none;
    max-height: none;
  }
  figcaption {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--muted-strong);
    text-align: center;
  }
  .bar {
    position: absolute;
    top: var(--space-3);
    right: var(--space-3);
    display: flex;
    align-items: center;
    gap: var(--space-1);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    cursor: default;
  }
  .count {
    margin-inline: var(--space-2);
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .side {
    position: absolute;
    top: 50%;
    translate: 0 -50%;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--surface);
    box-shadow: var(--shadow-md);
  }
  .side.left {
    left: var(--space-4);
  }
  .side.right {
    right: var(--space-4);
  }
</style>
