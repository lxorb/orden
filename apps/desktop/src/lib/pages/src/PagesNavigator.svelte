<script lang="ts">
  import File from 'lucide/dist/esm/icons/file.mjs'
  import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
  import ScrollText from 'lucide/dist/esm/icons/scroll-text.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import type { IconNode } from 'lucide'
  import { moved, pagesOf, removed, reshaped } from '@orden/markdown/pages'
  import { type PageNode, type Paper, PAPER_NAMES, PATTERNS } from '@orden/markdown/canvas'
  import { type Palette, readPalette } from '../../plane/src/api'
  import {
    carryPage,
    DIVIDER,
    draggedPage,
    dropOver,
    isPageDrag,
    longPress,
    menu,
    type MenuEntry,
    outlineKit,
  } from '../../ui-kit/src/api'
  import PagesThumb from './PagesThumb.svelte'
  import { shelvesOf, shownOf } from './thumbs'
  import { pages as showing } from './showing.svelte'
  import { PATTERN_ICONS, PATTERN_WORDS } from './templates'
  import { ListView } from '../../windows/src/api'
  import { workspace } from '../../workspace/src/api'

  const FIRST = 24
  const LEAST = 88
  const store = $derived(showing.current?.store ?? null)
  const pages = $derived(store?.pages ?? [])
  let list = $state<HTMLUListElement>()
  let wide = $state(0)
  let gap = $state(8)
  const where = new ListView()
  const shelves = $derived(shelvesOf(pages, wide, { least: LEAST, gap, edge: 1 }))
  const view = $derived(
    wide > 0
      ? shownOf(shelves, pages.length, where.top, where.room || window.innerHeight)
      : { from: 0, to: Math.min(FIRST, pages.length), above: 0, below: 0 },
  )
  let holding = $state<string | null>(null)
  let letting = 0
  const pinned = $derived.by(() => {
    if (holding === null) return -1
    const at = pages.findIndex((one) => one.id === holding)
    return at < view.from || at >= view.to ? at : -1
  })
  const shown = $derived.by(() => {
    const out = pages.slice(view.from, view.to).map((page, index) => ({
      page,
      at: view.from + index,
      away: false,
    }))
    const away = pages[pinned]
    if (away) out.splice(pinned < view.from ? 0 : out.length, 0, { page: away, at: pinned, away: true })
    return out
  })
  function spotOf(at: number): { top: number; start: number; width: number } {
    const { columns, tops } = shelves
    const cell = Math.max(0, (wide - gap * (columns - 1)) / columns)
    return {
      top: tops[Math.floor(at / columns)] ?? 0,
      start: (at % columns) * (cell + gap),
      width: cell,
    }
  }
  function held(event: FocusEvent) {
    window.clearTimeout(letting)
    const row = (event.target as HTMLElement).closest<HTMLElement>('li[data-id]')
    holding = row?.dataset.id ?? null
  }
  function letFocusGo() {
    window.clearTimeout(letting)
    letting = window.setTimeout(() => {
      if (!list?.contains(document.activeElement)) holding = null
    })
  }
  $effect(() => () => window.clearTimeout(letting))
  $effect(() => {
    const ul = list
    if (!ul) return
    const measure = () => {
      wide = ul.clientWidth
      const said = Number.parseFloat(getComputedStyle(ul).rowGap)
      gap = Number.isFinite(said) ? said : 8
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(ul)
    const unfollow = where.follow(ul, () => 0)
    return () => {
      watch.disconnect()
      unfollow?.()
    }
  })
  const spaceRoot = $derived(workspace.rootHolding(store?.path ?? null))
  const on = $derived(store?.showing ?? 0)
  const backing = $derived(pages.find((one) => one.file)?.file ?? null)
  let kit = $state.raw<Awaited<ReturnType<typeof outlineKit>> | null>(null)
  void outlineKit().then((one) => (kit = one))
  const known = $derived(kit !== null && pages.length > 0 && (backing === null || store?.outlineOf === backing))
  const headings = $derived(
    (store?.outline ?? []).map((one) => ({ level: one.level, text: one.title, meta: String(one.page) })),
  )
  const foldsOf = $derived(store?.path ?? '')
  const folded = $derived(kit ? kit.outlineFolds().of(foldsOf) : new Set<string>())
  const place = $derived.by(() => {
    const paper = pages[on - 1]?.page ?? on
    let found = -1
    for (const [index, one] of (store?.outline ?? []).entries()) {
      if (one.page <= paper) found = index
    }
    return found
  })
  function turnToHeading(index: number) {
    const heading = store?.outline[index]
    if (store && heading) store.turnToPaper(heading.page)
  }
  let over = $state<number | null>(null)
  let above = $state(true)
  let host = $state<HTMLElement>()
  let palette = $state.raw<Palette>({})
  $effect(() => {
    const element = host
    if (element) palette = readPalette(element)
  })
  function add(after: string | null) {
    const at = store?.addPage(after) ?? 0
    if (at) store?.turnTo(at)
  }
  const PAPER_ICONS: Record<Paper, IconNode> = {
    a4: File,
    letter: File,
    long: ScrollText,
  }
  const PAPER_WORDS: Record<Paper, string> = {
    a4: 'A4',
    letter: 'Letter',
    long: 'Long page',
  }
  function showMenu(event: MouseEvent, page: PageNode, at: number) {
    if (!store || store.readOnly) return
    menu.show(event, pageMenu(page), { title: `Page ${at + 1}` })
  }
  function pageMenu(page: PageNode): MenuEntry[] {
    return [
      { label: 'Add a page after this', icon: FilePlus, run: () => add(page.id) },
      {
        label: 'Delete this page',
        icon: Trash2,
        danger: true,
        disabled: pages.length < 2,
        run: () => store?.edit((canvas) => removed(canvas, page.id)),
      },
      DIVIDER,
      ...PAPER_NAMES.map((paper) => ({
        label: PAPER_WORDS[paper],
        icon: PAPER_ICONS[paper],
        disabled: page.paper === paper,
        run: () => store?.edit((canvas) => reshaped(canvas, page.id, { paper })),
      })),
      DIVIDER,
      ...PATTERNS.map((pattern) => ({
        label: PATTERN_WORDS[pattern],
        icon: PATTERN_ICONS[pattern],
        disabled: page.pattern === pattern,
        run: () => store?.edit((canvas) => reshaped(canvas, page.id, { pattern })),
      })),
    ]
  }
  function start(event: DragEvent, page: PageNode) {
    const note = store?.path
    if (note) carryPage(event.dataTransfer, { note, page: page.id })
  }
  function overPage(event: DragEvent, at: number) {
    if (!isPageDrag(event.dataTransfer) || store?.readOnly) return
    event.preventDefault()
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    over = at
    above = event.clientY < box.top + box.height / 2
  }
  function drop(event: DragEvent, at: number) {
    const carried = draggedPage(event.dataTransfer)
    over = null
    if (!carried) return
    event.preventDefault()
    if (carried.note !== store?.path) return
    const to = above ? at : at + 1
    store.edit((canvas) => {
      const from = pagesOf(canvas).findIndex((one) => one.id === carried.page)
      return moved(canvas, carried.page, to > from ? to - 1 : to)
    })
  }
</script>

{#if store && known}
  <div class="navigator" bind:this={host}>
    {#if headings.length}
      <div class="contents">
        {#if kit}
          <kit.OutlineTree
            doc={foldsOf}
            items={headings}
            {folded}
            {place}
            label="Contents"
            ontoggle={(key: string) => kit?.outlineFolds().toggle(foldsOf, key)}
            onopen={turnToHeading}
          />
        {/if}
      </div>
    {:else}
      <p class="none">No headings</p>
    {/if}
    <ul
      class="sheets"
      bind:this={list}
      style:padding-block="{view.above}px {view.below}px"
      onfocusin={held}
      onfocusout={letFocusGo}
    >
      {#each shown as { page, at, away } (page.id)}
        {@const spot = away ? spotOf(at) : null}
        <li
          data-id={page.id}
          class:away
          style:top={spot ? `${spot.top}px` : undefined}
          style:inset-inline-start={spot ? `${spot.start}px` : undefined}
          style:width={spot ? `${spot.width}px` : undefined}
        >
          <button
            class="page"
            class:is-on={at + 1 === on}
            data-reorder={page.id}
            data-drop={over === at ? (above ? 'before' : 'after') : undefined}
            draggable="true"
            aria-label="Page {at + 1}"
            aria-current={at + 1 === on ? 'true' : undefined}
            onclick={() => store.turnTo(at + 1)}
            oncontextmenu={(event) => showMenu(event, page, at)}
            use:longPress={(event) => showMenu(event, page, at)}
            ondragstart={(event) => start(event, page)}
            use:dropOver={(event) => overPage(event, at)}
            ondragleave={() => (over = null)}
            ondragend={() => (over = null)}
            ondrop={(event) => drop(event, at)}
          >
            <PagesThumb {page} {store} {palette} root={spaceRoot} />
            <span class="number">{at + 1}</span>
          </button>
        </li>
      {/each}
    </ul>

    {#if store.canAdd}
      <button class="add" onclick={() => add(null)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        Add a page
      </button>
    {/if}
  </div>
{/if}

<style>
  .navigator {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
  }
  .contents {
    margin: 0 calc(-1 * var(--space-1));
  }
  .none {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-row);
    text-align: center;
  }
  .navigator ul.sheets {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    position: relative;
  }
  .navigator li.away {
    position: absolute;
  }
  .page {
    --drop-edge: -3px;
    position: relative;
    display: block;
    width: 100%;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--surface);
    cursor: pointer;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .page > :global(canvas) {
    display: block;
    width: 100%;
    border-radius: inherit;
  }
  .page .number {
    position: absolute;
    inset-inline-end: 3px;
    bottom: 2px;
    color: var(--muted);
    font-size: 10px;
    line-height: 1;
  }
  .page.is-on {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  @media (hover: hover) {
    .page:hover {
      border-color: var(--line-strong);
    }
  }
  .add {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    font: inherit;
    cursor: pointer;
  }
  .add svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
    stroke-linecap: round;
  }
</style>
