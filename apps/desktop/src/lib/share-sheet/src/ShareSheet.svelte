<script lang="ts">
  import type { Snippet } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { BottomSheet } from '../../ui-controls/src/api'
  import { initial, Twist } from '../../ui-kit/src/api'
  import type { SharePreview } from './arrived'
  import { pathTo, placeRows, type SharePlace, type ShareSpace } from './kept'

  const {
    open,
    heading,
    preview,
    count = '',
    thumb = null,
    title = null,
    ontitle,
    titleLabel = 'Title',
    spaces = [],
    space = null,
    onspace,
    spaceMark,
    placesLabel,
    places,
    place = null,
    onplace,
    placeMark,
    action = 'Save',
    busy = false,
    trouble = '',
    onsave,
    oncancel,
  }: {
    open: boolean
    heading: string
    preview: SharePreview
    count?: string
    thumb?: string | null
    title?: string | null
    ontitle?: (typed: string) => void
    titleLabel?: string
    spaces?: readonly ShareSpace[]
    space?: string | null
    onspace?: (id: string) => void
    spaceMark?: Snippet<[ShareSpace]>
    placesLabel: string
    places: readonly SharePlace[]
    place?: string | null
    onplace: (id: string) => void
    placeMark?: Snippet<[SharePlace]>
    action?: string
    busy?: boolean
    trouble?: string
    onsave: () => void
    oncancel: () => void
  } = $props()
  const opened = new SvelteSet<string>()
  $effect(() => {
    for (const one of pathTo(places, place) ?? []) opened.add(one)
  })
  const rows = $derived(placeRows(places, (id) => opened.has(id)))
  function chose(event: MouseEvent, chosen: SharePlace) {
    const twisted = event.target instanceof Element && event.target.closest('[data-share-twist]')
    if (twisted || (chosen.id === place && chosen.children?.length)) {
      if (opened.has(chosen.id)) opened.delete(chosen.id)
      else opened.add(chosen.id)
    }
    if (!twisted) onplace(chosen.id)
  }
  function cancelled() {
    if (!busy) oncancel()
  }
  function saved(event: Event) {
    event.preventDefault()
    if (!busy && place !== null) onsave()
  }
</script>

<BottomSheet {open} lands label={heading} onclose={cancelled}>
  <form class="share" onsubmit={saved} data-share-sheet>
    <h2 class="heading">{heading}</h2>
    <div class="what">
      {#if thumb}
        <img class="thumb" src={thumb} alt="" draggable="false" data-share-thumb />
      {/if}
      <div class="about">
        {#if title !== null}
          <input
            class="orden-field"
            value={title}
            oninput={(event) => ontitle?.(event.currentTarget.value)}
            aria-label={titleLabel}
            enterkeyhint="done"
            spellcheck="false"
            data-share-title
          />
        {/if}
        {#if preview.lines && preview.lines !== title}
          <p class="lines" dir="auto" data-share-lines>{preview.lines}</p>
        {/if}
        {#if count}<p class="count" data-share-count>{count}</p>{/if}
      </div>
    </div>

    {#if spaces.length}
      <h3 class="label">Space</h3>
      <div class="spaces" role="radiogroup" aria-label="Space">
        {#each spaces as one (one.id)}
          <button
            type="button"
            class="orden-chip chip"
            class:is-on={one.id === space}
            role="radio"
            aria-checked={one.id === space}
            data-share-space={one.id}
            onclick={() => onspace?.(one.id)}
          >
            {#if spaceMark}{@render spaceMark(one)}{:else}<span class="mark">{initial(one.name)}</span>{/if}
            <span class="name">{one.name}</span>
          </button>
        {/each}
      </div>
    {/if}

    <h3 class="label">{placesLabel}</h3>
    <ul class="places" role="tree" aria-label={placesLabel}>
      {#each rows as row (row.place.id)}
        <li role="none">
          <button
            type="button"
            class="orden-row row"
            class:is-on={row.place.id === place}
            style:--level={row.depth}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-selected={row.place.id === place}
            aria-expanded={row.place.children?.length ? row.open : undefined}
            data-share-place={row.place.id}
            onclick={(event) => chose(event, row.place)}
          >
            {#if placeMark}{@render placeMark(row.place)}{/if}
            <span class="orden-row-label" dir="auto">{row.place.label}</span>
            {#if row.place.children?.length}
              <span class="orden-row-meta twist" data-share-twist><Twist open={row.open} /></span>
            {/if}
          </button>
        </li>
      {:else}
        <li class="none">Nothing here yet</li>
      {/each}
    </ul>

    {#if trouble}<p class="trouble" role="alert" data-share-trouble>{trouble}</p>{/if}
    <div class="acts">
      <button type="button" class="orden-button is-quiet" onclick={cancelled} data-share-cancel>Cancel</button>
      <button type="submit" class="orden-button" disabled={busy || place === null} aria-busy={busy} data-share-save
        >{action}</button
      >
    </div>
  </form>
</BottomSheet>

<style>
  .share {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .heading {
    margin: 0;
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .what {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }
  .thumb {
    flex: none;
    width: 56px;
    height: 56px;
    border-radius: var(--radius-md);
    object-fit: cover;
    background: var(--surface-2);
  }
  .about {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .about input {
    min-height: var(--touch-target);
  }
  .lines {
    margin: 0;
    color: var(--muted-strong);
    font-size: var(--text-sm);
    white-space: pre-line;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
  }
  .count {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .label {
    margin: var(--space-1) 0 0;
    color: var(--muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }
  .spaces {
    display: flex;
    gap: var(--space-2);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    margin-inline: calc(-1 * var(--space-4));
    padding-inline: var(--space-4);
  }
  .spaces::-webkit-scrollbar {
    display: none;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 14rem;
  }
  .mark {
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .places {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .row {
    min-height: var(--touch-target);
    padding-inline-start: calc(var(--row-pad) + var(--level, 0) * var(--row-indent));
  }
  .twist {
    align-self: stretch;
    display: grid;
    place-items: center;
    min-width: var(--touch-target);
    margin-inline-end: calc(-1 * var(--row-pad));
  }
  .twist :global(svg) {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .row.is-on :global(.mark) {
    stroke: var(--accent);
    opacity: 1;
  }
  .none {
    padding: var(--space-2) var(--row-pad);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .trouble {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .acts {
    position: sticky;
    bottom: 0;
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    padding-top: var(--space-2);
    background: var(--surface);
  }
  .acts::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    top: 100%;
    height: var(--touch-bottom);
    background: var(--surface);
  }
  .acts button {
    min-width: 5.5rem;
    min-height: var(--touch-target);
  }
</style>
