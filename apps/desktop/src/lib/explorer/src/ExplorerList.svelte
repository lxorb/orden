<script lang="ts">
  import { carried, dropOver, selectStem, spelled, type Spelling, menu } from '../../ui-kit/src/api'
  import { flushSync, untrack } from 'svelte'
  import { shortcuts } from '../../shortcuts/src/api'
  import { readableSize } from '../../accounts/src/api'
  import { isPicturePath, nameOf, folderOf, samePath } from '../../platform/src/api'
  import { when } from '../../ui-controls/src/api'
  import { renamePath } from './changes'
  import { dropInto, endDrag, over, startDrag } from './drag'
  import EntryMark from './EntryMark.svelte'
  import type { Entry } from './commands'
  import { between, linesDrawn, stepped } from './keys'
  import { roomMenu, rowMenu } from './menu'
  import { openFile } from './open'
  import { endingOf, type SortKey } from './order'
  import type { How } from './picked'
  import { explorerPrefs } from './prefs.svelte'
  import { THUMB_MOST, Thumbs } from './thumbs'
  import type { ExplorerView } from './view.svelte'

  const { view }: { view: ExplorerView } = $props()
  let scroller = $state<HTMLElement>()
  let scrollTop = $state(0)
  let height = $state(0)
  let width = $state(0)
  let rowHeight = $state(28)
  let spelling: Spelling = { typed: '', typedAt: 0 }
  const TILE = 112
  const rows = $derived(view.rows)
  const grid = $derived(explorerPrefs.view === 'grid')
  const columns = $derived(grid ? Math.max(1, Math.floor(Math.max(0, width - 16) / TILE)) : 1)
  const lineHeight = $derived(grid ? TILE : rowHeight)
  const lines = $derived(Math.ceil(rows.length / columns))
  const cursorAt = $derived(view.picked.cursor === null ? -1 : view.names.indexOf(view.picked.cursor))
  const drawn = $derived.by(() => {
    const [line, end] = linesDrawn(lines, lineHeight, scrollTop, height)
    const at = between(line * columns, Math.min(rows.length, end * columns))
    if (cursorAt < 0 || at.includes(cursorAt)) return at
    return [...at, cursorAt].sort((one, other) => one - other)
  })
  const thumbs = new Thumbs()
  $effect(() => {
    if (!grid) {
      untrack(() => thumbs.clear())
      return
    }
    const wanted = drawn.flatMap((index) => {
      const entry = rows[index]
      if (!entry || entry.folder || entry.size > THUMB_MOST || !isPicturePath(entry.name)) return []
      const stamp = `${entry.size}:${entry.modified}:${entry.mark ?? ''}`
      return [{ path: view.pathOf(entry.name), name: entry.name, stamp }]
    })
    const folder = view.listing?.path ?? null
    untrack(() => thumbs.want(folder, wanted))
  })
  $effect(() => () => {
    thumbs.clear()
    clearTimeout(opening)
  })
  const entryAt = $derived(cursorAt >= 0 ? cursorAt : 0)
  export const first = () => scroller?.querySelector<HTMLElement>('[data-entry]') ?? scroller
  export const focus = () => first()?.focus({ preventScroll: true })
  let holding: readonly Entry[] | null = null
  $effect.pre(() => {
    const shown = rows
    holding = scroller?.contains(document.activeElement) ? shown : null
  })
  $effect(() => {
    const shown = rows
    const now = document.activeElement
    if (!holding || (now && now !== document.body)) return
    untrack(() => (shown.length ? focus() : scroller?.focus({ preventScroll: true })))
  })
  function measure(node: HTMLElement) {
    if (!node.classList.contains('tile') && node.offsetHeight > 0) rowHeight = node.offsetHeight
  }
  function reach(index: number) {
    const box = scroller
    if (!box) return
    const top = Math.floor(index / columns) * lineHeight
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + lineHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + lineHeight - box.clientHeight
    flushSync()
    box.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true })
  }
  function landOn(index: number, how: How) {
    const name = view.names[index]
    if (name === undefined) return
    view.pick(name, how)
    reach(index)
  }
  function open(entry: Entry) {
    if (entry.folder) void view.go(view.pathOf(entry.name))
    else void openFile(view.pathOf(entry.name))
  }
  function page(): number {
    return Math.max(1, Math.floor((scroller?.clientHeight ?? lineHeight) / lineHeight) - 1)
  }
  function onkey(event: KeyboardEvent) {
    const run = event.defaultPrevented ? null : keyed(event)
    if (!run) return
    event.preventDefault()
    run()
  }
  function keyed(event: KeyboardEvent): (() => unknown) | null {
    const pressed = (id: string) => shortcuts.pressed(id, event)
    const { cursor, names } = view.picked
    const entry = rows[cursorAt]
    const chorded = event.ctrlKey || event.metaKey
    if (pressed('tree.select-all')) return () => view.pickAll()
    if (pressed('tree.deselect') && names.size) return () => view.pickNone()
    if (pressed('tree.open') && entry) return () => open(entry)
    if (pressed('tree.toggle') && cursor !== null) return () => view.pick(cursor, 'toggle')
    const down = pressed('tree.extend-down') || pressed('tree.down')
    const up = pressed('tree.extend-up') || pressed('tree.up')
    const key = down ? 'ArrowDown' : up ? 'ArrowUp' : event.altKey ? null : event.key
    if (explorerPrefs.view === 'columns' && !event.shiftKey) {
      if (key === 'ArrowRight' && entry?.folder) return () => open(entry)
      if (key === 'ArrowLeft') return () => view.up()
    }
    const to = key ? stepped(key, entry ? cursorAt : null, rows.length, columns, page()) : null
    if (to !== null) return () => landOn(to, event.shiftKey ? 'range' : chorded ? 'move' : 'one')
    if (event.key.length !== 1 || event.key === ' ' || chorded || event.altKey) return null
    const spelt = spelled(spelling, event.key, event.timeStamp, view.names)
    spelling = spelt
    return spelt.found >= 0 ? () => landOn(spelt.found, 'one') : null
  }
  function press(event: MouseEvent, entry: Entry) {
    const how: How = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'one'
    view.pick(entry.name, how)
  }
  const onEmpty = (event: Event) => event.target === scroller || event.target === room
  function pressEmpty(event: MouseEvent) {
    if (!banded && onEmpty(event)) view.pickNone()
  }
  let room = $state<HTMLElement>()
  interface Spot {
    x: number
    y: number
  }
  let band = $state.raw<{ from: Spot; to: Spot; kept: string[] } | null>(null)
  let banded = $state(false)
  function spotOf(event: PointerEvent, within: HTMLElement): Spot {
    const { top, left, right } = within.getBoundingClientRect()
    const rtl = getComputedStyle(within).direction === 'rtl'
    return { x: rtl ? right - event.clientX : event.clientX - left, y: event.clientY - top }
  }
  function bandStart(event: PointerEvent) {
    if (event.button !== 0 || !onEmpty(event) || !room) return
    const from = spotOf(event, room)
    band = { from, to: from, kept: event.ctrlKey || event.metaKey ? [...view.picked.names] : [] }
    banded = false
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  function bandMove(event: PointerEvent) {
    if (!band || !room) return
    const { from, kept } = band
    const to = spotOf(event, room)
    band = { from, to, kept }
    if (Math.abs(to.y - from.y) < 4 && Math.abs(to.x - from.x) < 4) return
    banded = true
    const crossed = (one: number, other: number, size: number, most: number) =>
      between(
        Math.max(0, Math.floor(Math.min(one, other) / size)),
        Math.min(most, Math.floor(Math.max(one, other) / size) + 1),
      )
    const across = grid ? crossed(from.x, to.x, TILE, columns) : [0]
    const names = crossed(from.y, to.y, lineHeight, lines).flatMap((line) =>
      across.flatMap((column) => view.names[line * columns + column] ?? []),
    )
    view.pickNames([...kept, ...names])
  }
  function bandEnd() {
    band = null
  }
  function roomMenuAt(event: MouseEvent) {
    if (onEmpty(event)) menu.show('outside', event, roomMenu(view))
  }
  export function menuHere() {
    const entry = rows[cursorAt]
    const row = scroller?.querySelector<HTMLElement>(`[data-index="${cursorAt}"]`)
    if (!entry || !row) return
    const box = row.getBoundingClientRect()
    menu.show(
      'outside',
      new MouseEvent('contextmenu', { clientX: box.left + 24, clientY: box.bottom }),
      rowMenu(view, entry),
    )
  }
  let taking = $state<string | null>(null)
  let opening: ReturnType<typeof setTimeout> | undefined
  function takeOver(name: string | null) {
    if (taking === name) return
    taking = name
    clearTimeout(opening)
    if (name === null) return
    opening = setTimeout(() => {
      taking = null
      void view.go(view.pathOf(name))
    }, 800)
  }
  function dragFrom(event: DragEvent, entry: Entry) {
    if (!view.picked.names.has(entry.name)) view.pick(entry.name, 'one')
    startDrag(event, view.chosen)
  }
  function carriesItself(entry: Entry): boolean {
    const path = view.pathOf(entry.name)
    return carried().some((one) => samePath(one, path))
  }
  function overRow(event: DragEvent, entry: Entry) {
    if (!entry.folder || carriesItself(entry)) return
    if (!over(event, view, view.pathOf(entry.name))) return
    event.stopPropagation()
    takeOver(entry.name)
  }
  function dropOnRow(event: DragEvent, entry: Entry) {
    if (!entry.folder || carriesItself(entry)) return
    event.stopPropagation()
    takeOver(null)
    dropInto(view, event, view.pathOf(entry.name))
  }
  function dropOnRoom(event: DragEvent) {
    const folder = view.listing?.path
    if (folder) dropInto(view, event, folder)
  }
  function named(entry: Entry, name: string | null) {
    view.renaming = null
    if (name !== null) void renamePath(view, view.pathOf(entry.name), name)
  }
  function nameKey(event: KeyboardEvent, entry: Entry) {
    event.stopPropagation()
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    named(entry, event.key === 'Enter' ? (event.currentTarget as HTMLInputElement).value : null)
    focus()
  }
  function kindOf(entry: Entry): string {
    if (entry.folder) return 'Folder'
    const ending = endingOf(entry.name)
    return ending ? ending.toUpperCase() : 'File'
  }
  const headings = $derived<[at: string, key: SortKey, label: string][]>([
    ['name', 'name', 'Name'],
    ['modified', 'modified', 'Modified'],
    ['size', 'size', 'Size'],
    view.search ? ['kind', 'folder', 'Folder'] : ['kind', 'kind', 'Kind'],
  ])
</script>

<div class="list" class:searching={!!view.search} class:narrow={explorerPrefs.view === 'columns'}>
  {#if !grid}
    <div class="head">
      {#each headings as [at, key, label] (at)}
        <button class="column {at}" onclick={() => explorerPrefs.sortBy(key)}>
          {label}
          {#if view.sort.key === key}
            <span class="turn" aria-hidden="true">{view.sort.down ? '↓' : '↑'}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="rows"
    role="listbox"
    tabindex="-1"
    aria-multiselectable="true"
    aria-label={view.folder ?? 'File explorer'}
    bind:this={scroller}
    bind:clientHeight={height}
    bind:clientWidth={width}
    onscroll={() => (scrollTop = scroller?.scrollTop ?? 0)}
    onkeydown={onkey}
    onclick={pressEmpty}
    onpointerdown={bandStart}
    onpointermove={bandMove}
    onpointerup={bandEnd}
    onpointercancel={bandEnd}
    use:dropOver={(event) => !!view.listing && over(event, view, view.listing.path)}
    ondrop={dropOnRoom}
    oncontextmenu={roomMenuAt}
    data-entry={rows.length ? undefined : ''}
  >
    {#if view.wrong}
      <p class="said">{view.wrong}</p>
    {:else if view.listing && !rows.length}
      <p class="said">This folder is empty.</p>
    {/if}
    <div class="room" bind:this={room} style:height="{lines * lineHeight}px">
      {#if band && banded}
        <div
          class="band"
          style:top="{Math.min(band.from.y, band.to.y)}px"
          style:height="{Math.abs(band.to.y - band.from.y)}px"
        ></div>
      {/if}
      {#each drawn as index (rows[index]?.name ?? index)}
        {@const entry = rows[index]}
        {#if entry}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="orden-row entry"
            class:tile={grid}
            class:is-picked={view.picked.names.has(entry.name)}
            class:is-taking={taking === entry.name}
            class:is-quiet={entry.hidden}
            role="option"
            aria-selected={view.picked.names.has(entry.name)}
            tabindex={index === entryAt ? 0 : -1}
            data-index={index}
            data-entry={index === entryAt ? '' : undefined}
            style:top="{Math.floor(index / columns) * lineHeight}px"
            style:inset-inline-start={grid ? `${(index % columns) * TILE}px` : undefined}
            use:measure
            onclick={(event) => press(event, entry)}
            ondblclick={() => open(entry)}
            oncontextmenu={(event) => menu.show('outside', event, rowMenu(view, entry))}
            draggable={view.renaming !== entry.name}
            ondragstart={(event) => dragFrom(event, entry)}
            ondragend={endDrag}
            use:dropOver={(event) => overRow(event, entry)}
            ondragleave={() => taking === entry.name && takeOver(null)}
            ondrop={(event) => dropOnRow(event, entry)}
          >
            {#if grid}
              <span class="face">
                {#if thumbs.shown.has(view.pathOf(entry.name))}
                  <img src={thumbs.shown.get(view.pathOf(entry.name))} alt="" draggable="false" />
                {:else}
                  <EntryMark path={view.pathOf(entry.name)} folder={entry.folder} />
                {/if}
              </span>
            {/if}
            <span class="name">
              {#if !grid}
                <EntryMark path={view.pathOf(entry.name)} folder={entry.folder} />
              {/if}
              {#if view.renaming === entry.name}
                <input
                  class="orden-field rename"
                  value={view.search ? nameOf(entry.name) : entry.name}
                  aria-label="Rename"
                  spellcheck="false"
                  autocomplete="off"
                  use:selectStem
                  onkeydown={(event) => nameKey(event, entry)}
                  onblur={(event) => {
                    if (view.renaming !== entry.name) return
                    named(entry, event.currentTarget.value)
                    if (!event.relatedTarget) focus()
                  }}
                  onclick={(event) => event.stopPropagation()}
                  ondblclick={(event) => event.stopPropagation()}
                />
              {:else}
                <span class="orden-row-label" dir="auto">{view.search ? nameOf(entry.name) : entry.name}</span>
                {#if view.search && folderOf(entry.name)}
                  <span class="where orden-one-line" dir="auto">{folderOf(entry.name)}</span>
                {/if}
              {/if}
            </span>
            {#if !grid}
              <span class="orden-row-meta modified">{when(entry.modified, 'short')}</span>
              <span class="orden-row-meta size">{entry.folder ? '' : readableSize(entry.size)}</span>
              <span class="orden-row-meta kind">{view.search ? folderOf(entry.name) : kindOf(entry)}</span>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  </div>
</div>

<style>
  .list {
    --columns: minmax(0, 1fr) 9.5rem 5.5rem 5.5rem;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  @container (max-width: 34rem) {
    .list {
      --columns: minmax(0, 1fr) 8.5rem 5rem;
    }
    .kind {
      display: none;
    }
  }
  @container (max-width: 22rem) {
    .list {
      --columns: minmax(0, 1fr) 5rem;
    }
    .modified {
      display: none;
    }
  }
  .head,
  .entry {
    display: grid;
    grid-template-columns: var(--columns);
    align-items: center;
  }
  .head {
    flex: none;
    padding: 0 var(--space-2);
    border-bottom: 1px solid var(--line);
  }
  .column {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    height: var(--row-height-sm);
    padding: 0 var(--row-pad);
    border: none;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-xs);
    text-align: start;
  }
  @media (hover: hover) {
    .column:hover {
      color: var(--text-strong);
    }
  }
  .column.size {
    justify-content: flex-end;
  }
  .rows {
    position: relative;
    flex: 1;
    min-height: 0;
    padding: 0 var(--space-2);
    overflow-y: auto;
  }
  .room {
    position: relative;
  }
  .entry {
    position: absolute;
    inset-inline: 0;
  }
  .list.narrow {
    --columns: minmax(0, 1fr) 5rem;
  }
  .list.narrow .modified,
  .list.narrow .kind {
    display: none;
  }
  .list.searching {
    --columns: minmax(0, 1fr) 9.5rem 5.5rem minmax(0, 0.8fr);
  }
  .where {
    display: none;
    flex: none;
    max-width: 45%;
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .list.searching.narrow {
    --columns: minmax(0, 1fr) 5rem;
  }
  .list.searching.narrow .where,
  .tile .where {
    display: block;
  }
  .list.searching .tile .name {
    flex-direction: column;
    gap: 0;
  }
  .tile .where {
    max-width: 100%;
  }
  @container (max-width: 34rem) {
    .list.searching {
      --columns: minmax(0, 1fr) 8.5rem 5rem;
    }
    .list.searching .where {
      display: block;
    }
  }
  @container (max-width: 22rem) {
    .list.searching {
      --columns: minmax(0, 1fr) 5rem;
    }
  }
  .entry.tile {
    display: flex;
    flex-direction: column;
    justify-content: center;
    width: 112px;
    height: 104px;
    padding: var(--space-1);
    inset-inline-end: auto;
  }
  .face {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
  }
  .face img {
    max-width: 64px;
    max-height: 64px;
    border-radius: var(--radius-sm);
    object-fit: contain;
  }
  .face :global(.mark) {
    width: 40px;
    height: 40px;
  }
  .tile .name {
    justify-content: center;
    width: 100%;
    text-align: center;
  }
  .name {
    display: flex;
    gap: var(--row-gap);
    align-items: center;
    min-width: 0;
  }
  .size {
    text-align: end;
  }
  .rename {
    flex: 1;
    min-width: 0;
    min-height: 0;
    height: calc(var(--row-height) - var(--space-1));
  }
  .band {
    position: absolute;
    inset-inline: 0;
    z-index: var(--z-raised);
    border: 1px solid var(--accent);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    pointer-events: none;
  }
  .said {
    margin: var(--space-6) var(--space-4);
    color: var(--muted);
    font-size: var(--text-sm);
    text-align: center;
  }
  [dir='auto'] {
    text-align: -webkit-match-parent;
    text-align: match-parent;
  }
</style>
