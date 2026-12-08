<script lang="ts">
  import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
  import type { Bookmark, Entry, OpenHow } from '@orden/contracts'
  import {
    carried,
    carriedNothing,
    carriedRows,
    carryBookmark,
    draggedBookmark,
    dropOver,
    GRAPH_MARK,
    isTreeDrag,
    longPress,
    menu,
    type MenuEntry,
    roving,
    SEARCH_MARK,
  } from '../../ui-kit/src/api'
  import { onMount } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { door } from '@orden/markdown/door'
  import { isBaseTarget } from '@orden/markdown/links'
  import BookmarkTile from './BookmarkTile.svelte'
  import { fileMark } from '../../marks/src/api'
  import type { FileMark as Mark } from '@orden/contracts'
  import { FileMark } from '../../marks/src/api'
  import { folderNote } from '../../tree/src/api'
  import { bookmarkEntry, iconEntries } from '../../row-menu/src/api'
  import { dur, scale } from '../../platform/src/api'
  import { rowName } from '../../platform/src/api'
  import { basesOn } from '../../gates/src/api'
  import { insideSpace, samePath } from '../../platform/src/api'
  import { isTile } from '../../space-kept/src/api'
  import { essentials, workspace, howFor, middleOpens, type TabAsk, tabAsk } from '../../workspace/src/api'
  import { tabLetters, tabUnloading } from '../../tab-strip/src/api'

  const {
    onsearch,
    nameOf = (heading: string) => heading,
    onlisted = () => undefined,
  }: {
    onsearch: (query: string) => void
    nameOf?: (heading: string) => string
    onlisted?: (listed: boolean) => void
  } = $props()
  interface Row {
    mark: Bookmark
    at: number
    label: string
    note: string | null
    path: string | null
    face: string | null
    folder: boolean
    kind: Mark | null
    active: boolean
    front: boolean
    unloaded: boolean
  }
  function essentialOf(path: string | null) {
    return path === null
      ? undefined
      : workspace.tabs.find((one) => one.essential !== null && samePath(one.essential, path))
  }
  const byPath = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const found = new Map<string, Entry>()
    const walk = (entries: readonly Entry[]) => {
      for (const entry of entries) {
        found.set(entry.path, entry)
        if (entry.children.length) walk(entry.children)
      }
    }
    if (workspace.tree) walk(workspace.tree.children)
    return found
  })
  function rowFor(mark: Bookmark, at: number, root: string): Row | null {
    const shared = { mark, at }
    if (mark.kind === 'search' || mark.kind === 'graph') {
      return {
        ...shared,
        label: mark.text,
        note: null,
        path: null,
        face: null,
        folder: false,
        kind: null,
        active: false,
        front: false,
        unloaded: false,
      }
    }
    const inside = mark.kind === 'block' ? (mark.path.split('#')[0] ?? '') : mark.path
    const entry = byPath.get(insideSpace(root, inside))
    if (!entry || (!basesOn() && isBaseTarget(entry.path))) return null
    const named = mark.kind === 'heading' || mark.kind === 'block'
    const own = entry.is_dir ? folderNote(entry) : null
    return {
      ...shared,
      label: mark.kind === 'heading' ? nameOf(mark.text) : named ? mark.text : rowName(entry.name, entry.is_dir),
      note: named ? rowName(entry.name, entry.is_dir) : null,
      path: entry.path,
      face: own?.path ?? entry.path,
      folder: entry.is_dir && !own,
      kind: own ? fileMark(own.name) : entry.is_dir ? 'file' : fileMark(entry.name),
      active:
        !entry.is_dir &&
        (mark.kind === 'note'
          ? samePath(workspace.active?.essential ?? null, entry.path)
          : workspace.active?.path === entry.path),
      front:
        !entry.is_dir &&
        mark.kind === 'note' &&
        !workspace.active?.essential &&
        samePath(workspace.active?.path ?? null, entry.path),
      unloaded: mark.kind === 'note' && !!essentialOf(entry.path)?.unloaded,
    }
  }
  const drawn = $derived.by((): Row[] => {
    const root = workspace.activeSpace?.root
    if (root === undefined) return []
    return workspace.bookmarks.list.flatMap((mark, at) => rowFor(mark, at, root) ?? [])
  })
  const tiles = $derived(drawn.filter((row) => isTile(row.mark)))
  const rows = $derived(drawn.filter((row) => !isTile(row.mark)))
  $effect(() => onlisted(rows.length > 0))
  const reckoning = door(essentials)
  let hands = $state.raw<Awaited<ReturnType<typeof essentials>> | null>(null)
  const reach = () => {
    if (!hands) void reckoning().then((one) => (hands = one))
  }
  const carriedTab = $derived(workspace.tabs.find((one) => one.id === workspace.panes.dragging?.tabId))
  const offered = $derived.by(() => {
    if (!workspace.panes.dragging) return false
    if (workspace.panes.dragging.tabId === null) {
      return carried().some((one) => workspace.entryAt(one)?.is_dir === false)
    }
    if (!carriedTab) return false
    const path = carriedTab.path
    const mark = path ? workspace.bookmarks.forEntry({ path, is_dir: false }) : null
    return mark ? !workspace.bookmarks.has(mark) : (hands?.keepable(carriedTab) ?? false)
  })
  $effect(() => {
    if (workspace.panes.dragging) reach()
  })
  const landing = $derived(hands?.landing ?? null)
  function early(event: DragEvent) {
    if (!isTreeDrag(event.dataTransfer)) return
    event.preventDefault()
    reach()
  }
  function late(event: DragEvent) {
    if (!isTreeDrag(event.dataTransfer)) return
    event.preventDefault()
    const rows = carriedRows(event.dataTransfer)
    const at = workspace.bookmarks.list.length
    void reckoning().then((one) => one.keepRows(rows, at, (path) => byPath.get(path)))
  }
  let dragging = $state<number | null>(null)
  let grid = $state<HTMLUListElement>()
  let raised = $state(false)
  const empty = $derived(offered && !tiles.length)
  const listTakes = $derived(!carriedTab?.path)
  $effect(() => {
    raised = empty && carriedTab !== undefined
    if (!empty || !listTakes) return
    const watch = (event: MouseEvent) => {
      const box = grid?.getBoundingClientRect()
      if (!box) return
      if (event.clientY < box.top) raised = true
      else if (event.clientY > box.bottom && event.clientX >= box.left && event.clientX <= box.right) raised = false
    }
    const moves = ['dragenter', 'dragover', 'pointermove'] as const
    for (const one of moves) window.addEventListener(one, watch, true)
    return () => {
      for (const one of moves) window.removeEventListener(one, watch, true)
    }
  })
  function open(row: Row, how: OpenHow) {
    const mark = row.mark
    switch (mark.kind) {
      case 'note':
        if (row.path) void workspace.openEntry(row.path, how)
        break
      case 'folder':
        if (row.path) workspace.revealFolder(row.path)
        break
      case 'heading':
        void workspace.openAtHeading(mark.path, mark.text, how)
        break
      case 'search':
        onsearch(mark.text)
        break
      case 'block':
        void workspace.openAtBlock(mark.path, how)
        break
      case 'graph':
        workspace.graphSettings.take(mark.view)
        workspace.openGraph()
        break
    }
  }
  function pressed(row: Row, ask: TabAsk) {
    if (row.mark.kind === 'note' && row.path) {
      const path = row.path
      void reckoning().then((one) => (ask === 'plain' ? one.openEssential(path) : one.openInStrip(path, howFor(ask))))
      return
    }
    open(row, howFor(ask, { preview: true }))
  }
  function keepAsTab(row: Row) {
    const path = row.path
    if (path) void reckoning().then((one) => one.keepAsTab(path))
  }
  let letters = $state.raw<Awaited<ReturnType<typeof tabLetters>> | null>(null)
  onMount(() => {
    void tabLetters().then((one) => (letters = one))
  })
  function letterOf(row: Row): { 'data-essential-letter'?: string; 'aria-keyshortcuts'?: string } {
    const given = letters?.essentialLetters.given
    const letter = given && row.path && isTile(row.mark) ? given[row.path] : undefined
    return letter ? { 'data-essential-letter': letter, 'aria-keyshortcuts': `Alt+${letter}` } : {}
  }
  function startDrag(event: DragEvent, row: Row) {
    reach()
    carryBookmark(event.dataTransfer, row.mark, row.at, isTile(row.mark))
    dragging = row.at
  }
  function endDrag() {
    landing?.clear()
    dragging = null
    carriedNothing()
  }
  function over(event: DragEvent, row: Row) {
    if (!hands?.takes(event)) return
    landing?.over(row.at, dragging !== null && dragging < row.at)
  }
  function drop(event: DragEvent, row: Row) {
    event.preventDefault()
    const after = landing?.after ?? false
    if (hands?.keepCarried(event, after ? row.at + 1 : row.at, (path) => byPath.get(path))) {
      endDrag()
      return
    }
    const from = workspace.bookmarks.indexOf(draggedBookmark(event.dataTransfer))
    endDrag()
    if (from === null) return
    const moving = workspace.bookmarks.list[from]
    if (!moving) return
    workspace.bookmarks.move(from, row.at)
  }
  const titleOf = (row: Row) => (row.mark.kind === 'search' ? 'Search' : row.label)
  function rowMenu(row: Row, unloading: MenuEntry[] = []): MenuEntry[] {
    const icons = row.mark.kind === 'note' || row.mark.kind === 'folder' ? iconEntries(row.face, row.folder) : []
    return [
      ...(row.mark.kind === 'note' && row.path
        ? [{ label: 'Open in new tab', icon: AppWindow, run: () => pressed(row, 'front') }]
        : []),
      ...unloading,
      ...icons,
      ...bookmarkEntry(row.mark),
    ]
  }
  function showMenu(event: MouseEvent, row: Row) {
    const own = row.mark.kind === 'note' ? essentialOf(row.path) : undefined
    if (!own) {
      menu.show(event, rowMenu(row), { title: titleOf(row) })
      return
    }
    event.preventDefault()
    event.stopPropagation()
    void tabUnloading().then(({ unloadEntries }) =>
      menu.show(event, rowMenu(row, unloadEntries(own)), { title: titleOf(row) }),
    )
  }
  const rowAt = (element: HTMLElement) => drawn.find((one) => one.at === Number(element.dataset.at))
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

{#if drawn.length || offered}
  <div
    class="bookmarks"
    class:is-floating={!drawn.length}
    onpointerenter={reach}
    onfocusin={reach}
    ondragenter={reach}
    use:roving={{
      current: '.is-on',
      rows: '.tile, .row',
      label: (element) => element.getAttribute('aria-label') ?? element.textContent,
      sideways: (key, element) => element.classList.contains('tile') && (hands?.along(key, element) ?? false),
      remove: (element) => {
        const row = rowAt(element)
        if (row) workspace.bookmarks.remove(row.mark)
      },
      open: (element) => element.click(),
      peek: (element) => {
        element.click()
        element.focus()
      },
      menu: (element, at) => element.dispatchEvent(at),
    }}
  >
    {#if tiles.length || offered}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <ul
        bind:this={grid}
        class="orden-tiles tiles"
        class:is-taking={(landing?.at ?? null) !== null && !tiles.length}
        class:is-floating={!tiles.length}
        class:is-raised={raised}
        data-bookmark-drop
        aria-label="Essentials"
        onkeydown={(event) => hands?.gridKey(event)}
        use:dropOver={(event) => (hands ? hands.overGrid(event) : early(event))}
        ondragleave={(event) => hands?.leaving(event)}
        ondrop={(event) => (hands ? hands.dropOnGrid(event, (path) => byPath.get(path)) : late(event))}
      >
        {#each tiles as tile (`${tile.mark.kind}:${tile.mark.path}`)}
          <li
            animate:flip={{ duration: dur(150), easing: cubicOut }}
            in:scale={{ start: 0.9, duration: dur(150), easing: cubicOut }}
            out:scale={{ start: 0.9, duration: dur(150), easing: cubicOut }}
          >
            <BookmarkTile
              path={tile.path ?? ''}
              name={tile.label}
              mark={tile.kind ?? 'note'}
              active={tile.active}
              front={tile.front}
              unloaded={tile.unloaded}
              slot={landing?.at === tile.at ? (landing.after ? 'after' : 'before') : null}
              data-at={tile.at}
              {...letterOf(tile)}
              onopen={(ask: TabAsk) => pressed(tile, ask)}
              ondblclick={(event: MouseEvent) => tabAsk(event) === 'plain' && keepAsTab(tile)}
              onmenu={(event: MouseEvent) => showMenu(event, tile)}
              ondragstart={(event: DragEvent) => startDrag(event, tile)}
              ondragend={endDrag}
            />
          </li>
        {:else}
          <li class="is-empty" aria-hidden="true"></li>
        {/each}
      </ul>
    {/if}

    {#if rows.length}
      <p class="orden-section">Essentials</p>

      <ul class="list">
        {#each rows as row (`${row.mark.kind}:${row.mark.path}:${row.mark.text}`)}
          {@const lands = landing?.at === row.at}
          {@const text = row.label}
          <li>
            <button
              class="orden-row row"
              class:is-quiet={row.mark.kind === 'folder'}
              class:is-on={row.active}
              class:is-unloaded={row.unloaded}
              class:above={lands && !landing.after}
              class:below={lands && landing.after}
              data-at={row.at}
              {...letterOf(row)}
              draggable="true"
              onclick={(event) => pressed(row, tabAsk(event))}
              ondblclick={(event) =>
                tabAsk(event) === 'plain' && (row.mark.kind === 'note' ? keepAsTab(row) : open(row, {}))}
              use:middleOpens={(event) => pressed(row, tabAsk(event))}
              oncontextmenu={(event) => showMenu(event, row)}
              use:longPress={(event) => showMenu(event, row)}
              ondragstart={(event) => startDrag(event, row)}
              use:dropOver={(event) => over(event, row)}
              ondragleave={(event) => hands?.leaving(event)}
              ondragend={endDrag}
              ondrop={(event) => drop(event, row)}
            >
              {#if row.kind && row.face}
                <FileMark mark={row.kind} path={row.face} />
              {:else if row.kind}
                <FileMark mark={row.kind} />
              {:else if row.mark.kind === 'graph'}
                <svg class="orden-row-mark" viewBox="0 0 13 13"><path d={GRAPH_MARK} /></svg>
              {:else}
                <svg class="orden-row-mark" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
              {/if}
              {@render label(text)}
              {#if row.note}<span class="orden-row-meta">{row.note}</span>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}

<style>
  .bookmarks {
    position: relative;
  }
  .tiles.is-floating {
    position: absolute;
    inset: 0 0 auto;
    margin-block: 0;
  }
  .tiles.is-floating.is-raised {
    z-index: var(--z-raised);
    background: var(--side-ground, var(--side-bar-bg-color));
  }
  .tiles.is-floating .is-empty {
    height: calc(2 * var(--space-1) + 1lh);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
  .tiles.is-floating + .orden-section {
    margin-top: 0;
    visibility: hidden;
  }
  .list {
    list-style: none;
    margin: 0 0 var(--space-2);
    padding: 0;
  }
  .row {
    position: relative;
    padding-inline-start: calc(var(--icon-md) + var(--space-1));
  }
  .row.is-unloaded > :global(.mark) {
    opacity: 0.45;
  }
  .row.above::before,
  .row.below::after {
    content: '';
    position: absolute;
    left: 4px;
    right: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
  .row.above::before {
    top: -1px;
  }
  .row.below::after {
    bottom: -1px;
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.8;
  }
</style>
