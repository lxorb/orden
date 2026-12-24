<script lang="ts">
  import { untilLoaded, pressLoaded } from '@orden/contracts'
  import AppWindow from 'lucide/dist/esm/icons/app-window.mjs'
  import type { Bookmark, Entry, FileMark as Mark, OpenHow } from '@orden/contracts'
  import {
    bookmarkDrag,
    carried,
    carriedNothing,
    carriedRows,
    dropOver,
    GRAPH_MARK,
    isTreeDrag,
    longPress,
    menu,
    type MenuEntry,
    readIcon,
    roving,
    SEARCH_MARK,
  } from '../../ui-kit/src/api'
  import { onMount } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { on } from 'svelte/events'
  import { door } from '@orden/markdown/door'
  import { isBaseTarget } from '@orden/markdown/links'
  import { chosenIcon, faceOf, FileMark, fileMark, initialOf } from '../../marks/src/api'
  import { folderNote } from '../../tree/src/api'
  import { bookmarkEntry, iconEntries } from '../../row-menu/src/api'
  import { dur, insideSpace, rowName, samePath, scale } from '../../platform/src/api'
  import { basesOn } from '../../gates/src/api'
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
    entry: Entry | null
    own: Entry | null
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
    if (mark.kind === 'search' || mark.kind === 'graph') {
      return { mark, at, label: mark.text, note: null, entry: null, own: null }
    }
    const inside = mark.kind === 'block' ? (mark.path.split('#')[0] ?? '') : mark.path
    const entry = byPath.get(insideSpace(root, inside))
    if (!entry || (!basesOn() && isBaseTarget(entry.path))) return null
    const name = rowName(entry.name, entry.is_dir)
    const named = mark.kind === 'heading' || mark.kind === 'block'
    return {
      mark,
      at,
      label: mark.kind === 'heading' ? nameOf(mark.text) : named ? mark.text : name,
      note: named ? name : null,
      entry,
      own: entry.is_dir ? folderNote(entry) : null,
    }
  }
  const pathOf = (row: Row) => row.entry?.path ?? ''
  const markOf = ({ entry, own }: Row): Mark =>
    own ? fileMark(own.name) : entry && !entry.is_dir ? fileMark(entry.name) : 'file'
  const slotOf = (row: Row) => (landing?.at === row.at ? (landing.after ? 'after' : 'before') : undefined)
  const isFront = (row: Row) => row.entry?.is_dir === false && samePath(workspace.active?.path ?? null, row.entry.path)
  const drawn = $derived.by((): Row[] => {
    const root = workspace.activeSpace?.root
    if (root === undefined) return []
    return workspace.bookmarks.list.flatMap((mark, at) => rowFor(mark, at, root) ?? [])
  })
  const tiles = $derived(drawn.filter((row) => isTile(row.mark)))
  const rows = $derived(drawn.filter((row) => !isTile(row.mark)))
  $effect(() => onlisted(rows.length > 0))
  function essentialOf({ mark, entry }: Row) {
    if (!isTile(mark) || !entry) return undefined
    return workspace.tabs.find((one) => one.essential !== null && samePath(one.essential, entry.path))
  }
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
    const heard = ['dragenter', 'dragover', 'pointermove'].map((one) =>
      on(window, one, (event) => watch(event as MouseEvent), { capture: true }),
    )
    return () => {
      for (const unheard of heard) unheard()
    }
  })
  function pressed({ mark, entry }: Row, ask: TabAsk, how: OpenHow = howFor(ask, { preview: true })) {
    switch (mark.kind) {
      case 'note':
        if (entry) {
          const { path } = entry
          void reckoning().then((one) =>
            ask === 'plain' ? one.openEssential(path) : one.openInStrip(path, howFor(ask)),
          )
        }
        break
      case 'folder':
        if (entry) workspace.revealFolder(entry.path)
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
  function pressedTwice(event: MouseEvent, row: Row) {
    if (tabAsk(event) !== 'plain') return
    if (isTile(row.mark)) void reckoning().then((one) => one.keepAsTab(pathOf(row)))
    else pressed(row, 'plain', {})
  }
  let letters = $state.raw<Awaited<ReturnType<typeof tabLetters>> | null>(null)
  onMount(() => {
    void untilLoaded(tabLetters).then((one) => (letters = one))
  })
  function letterOf(row: Row): { 'data-essential-letter'?: string; 'aria-keyshortcuts'?: string } {
    const letter = letters?.essentialLetters.given[pathOf(row)]
    return letter ? { 'data-essential-letter': letter, 'aria-keyshortcuts': `Alt+${letter}` } : {}
  }
  function startDrag(event: DragEvent, row: Row) {
    reach()
    bookmarkDrag.carry(event.dataTransfer, { mark: row.mark, tile: isTile(row.mark) })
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
    const from = workspace.bookmarks.indexOf(bookmarkDrag.of(event.dataTransfer)?.mark ?? null)
    endDrag()
    if (from !== null && workspace.bookmarks.list[from]) workspace.bookmarks.move(from, row.at)
  }
  async function showMenu(event: MouseEvent, row: Row) {
    const { mark, entry, own } = row
    const tab = essentialOf(row)
    const title = { title: mark.kind === 'search' ? 'Search' : row.label }
    const icons =
      mark.kind === 'note' || mark.kind === 'folder'
        ? iconEntries((own ?? entry)?.path ?? null, !!entry?.is_dir && !own)
        : []
    const entries = (unloading: MenuEntry[]): MenuEntry[] => [
      ...(isTile(mark) ? [{ label: 'Open in new tab', icon: AppWindow, run: () => pressed(row, 'front') }] : []),
      ...unloading,
      ...icons,
      ...bookmarkEntry(mark),
    ]
    if (!tab) {
      menu.show(event, entries([]), title)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const { unloadEntries } = await pressLoaded(tabUnloading)
    menu.show(event, entries(unloadEntries(tab)), title)
  }
  const acts = (row: Row) => ({
    draggable: true,
    'data-at': row.at,
    onclick: (event: MouseEvent) => pressed(row, tabAsk(event)),
    ondblclick: (event: MouseEvent) => pressedTwice(event, row),
    oncontextmenu: (event: MouseEvent) => showMenu(event, row),
    ondragstart: (event: DragEvent) => startDrag(event, row),
    ondragend: endDrag,
  })
  const rowAt = (element: HTMLElement) => drawn.find((one) => one.at === Number(element.dataset.at))
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

{#snippet tile(row: Row)}
  {@const path = pathOf(row)}
  {@const mark = markOf(row)}
  {@const lettered = faceOf(mark, readIcon(chosenIcon(path)) !== null) === 'letter'}
  <button
    type="button"
    class="orden-tile tile"
    class:is-on={samePath(workspace.active?.essential ?? null, path)}
    class:is-front={!workspace.active?.essential && isFront(row)}
    class:is-unloaded={essentialOf(row)?.unloaded}
    class:is-before={slotOf(row) === 'before'}
    class:is-after={slotOf(row) === 'after'}
    title={row.label}
    aria-label={row.label}
    use:middleOpens={(event) => pressed(row, tabAsk(event))}
    use:longPress={(event) => showMenu(event, row)}
    {...acts(row)}
    {...letterOf(row)}
  >
    {#if lettered}
      <span class="orden-tile-letter" aria-hidden="true">{initialOf(row.label)}</span>
    {:else}
      <span class="orden-tile-face" aria-hidden="true"><FileMark {mark} {path} /></span>
    {/if}
  </button>
{/snippet}

{#if drawn.length || offered}
  <div
    class="bookmarks"
    class:is-floating={!drawn.length}
    role="presentation"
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
        {#each tiles as row (`${row.mark.kind}:${row.mark.path}`)}
          <li
            animate:flip={{ duration: dur(150), easing: cubicOut }}
            in:scale={{ start: 0.9, duration: dur(150), easing: cubicOut }}
            out:scale={{ start: 0.9, duration: dur(150), easing: cubicOut }}
          >
            {@render tile(row)}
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
          <li>
            <button
              class="orden-row row"
              class:is-quiet={row.mark.kind === 'folder'}
              class:is-on={isFront(row)}
              data-reorder={row.at}
              data-drop={slotOf(row)}
              use:middleOpens={(event) => pressed(row, tabAsk(event))}
              use:longPress={(event) => showMenu(event, row)}
              use:dropOver={(event) => over(event, row)}
              ondragleave={(event) => hands?.leaving(event)}
              ondrop={(event) => drop(event, row)}
              {...acts(row)}
            >
              {#if row.entry}
                <FileMark mark={markOf(row)} path={(row.own ?? row.entry).path} />
              {:else}
                <svg class="orden-row-mark orden-stroked" viewBox="0 0 13 13"
                  ><path d={row.mark.kind === 'graph' ? GRAPH_MARK : SEARCH_MARK} /></svg
                >
              {/if}
              {@render label(row.label)}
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
  .tile.is-unloaded > span {
    opacity: 0.45;
  }
  svg {
    stroke-width: 1.4;
    opacity: 0.8;
  }
</style>
