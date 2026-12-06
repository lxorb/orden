<script lang="ts">
  import MoveVertical from 'lucide/dist/esm/icons/move-vertical.mjs'
  import {
    carrySection,
    draggedSection,
    dropOver,
    isSectionDrag,
    longPress,
    menu,
    type MenuEntry,
    roving,
    Twist,
    viewport,
  } from '../../ui-kit/src/api'
  import { onTwist, treeStep, workspace } from '../../workspace/src/api'
  import { headingAt, lineOf, movesSection } from '../../documents/src/api'
  import { bookmarkEntry } from '../../row-menu/src/api'
  import { onceAFrame } from '../../platform/src/api'
  import { onMount } from 'svelte'
  import { outlineFolds, outlineNote } from './outline-folds.svelte'
  import { foldable, FOOTNOTES_KEY, holderOf, outlineRows, type OutlineRow } from './outline-rows'

  const {
    shown,
    ongoto,
    onmovesection,
  }: {
    shown: boolean
    ongoto?: ((line: number) => void) | undefined
    onmovesection?: ((from: number, to: number) => void) | undefined
  } = $props()
  function jump(line: number) {
    const tab = workspace.panelTab
    if (tab && tab.id !== workspace.activeTabId) workspace.activate(tab.id)
    ongoto?.(line)
  }
  let headingWords = $state<(text: string) => string>()
  onMount(() => {
    import('@orden/markdown/escapes').then(
      (one) => (headingWords = one.headingWords),
      () => undefined,
    )
  })
  const headingName = (text: string): string => headingWords?.(text) ?? text
  const note = $derived(outlineNote())
  const folded = $derived(outlineFolds.of(note))
  const rows = $derived(outlineRows(workspace.headings, folded))
  const nests = $derived(foldable(workspace.headings).length > 0)
  const notesShut = $derived(folded.has(FOOTNOTES_KEY))
  let byTop = $state(false)
  let seen: { id?: string | undefined; cursor?: number | undefined; anchor?: number | undefined } = {}
  $effect.pre(() => {
    const tab = workspace.panelTab
    const now = { id: tab?.id, cursor: tab?.cursor, anchor: tab?.anchor }
    if (now.id !== seen.id || now.cursor !== seen.cursor) byTop = false
    else if (now.anchor !== seen.anchor) byTop = true
    seen = now
  })
  const current = $derived.by(() => {
    if (!shown) return -1
    const tab = workspace.panelTab
    const headings = workspace.headings
    if (!tab || !headings.length) return -1
    const line =
      byTop && tab.anchor !== undefined ? lineOf(tab.doc, tab.anchor) : (tab.line ?? lineOf(tab.doc, tab.cursor ?? 0))
    return headingAt(headings, line)
  })
  const holder = $derived(holderOf(rows, current))
  let list = $state<HTMLElement>()
  let dropAt = $state<number | null>(null)
  let dropAbove = $state(false)
  let dragging = $state<number | null>(null)
  function startSection(event: DragEvent, at: number) {
    carrySection(event.dataTransfer, at)
    dragging = at
  }
  function endSection() {
    dropAt = null
    dragging = null
  }
  function overSection(event: DragEvent, at: number) {
    if (!isSectionDrag(event.dataTransfer)) return
    if (dragging !== null && !movesSection(workspace.headings, dragging, at)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    dropAt = at
    dropAbove = dragging !== null && dragging > at
  }
  function dropSection(event: DragEvent, at: number) {
    event.preventDefault()
    const from = draggedSection(event.dataTransfer)
    endSection()
    if (from !== null) onmovesection?.(from, at)
  }
  function headingMenu(at: number, text: string): MenuEntry[] {
    return [...bookmarkEntry(workspace.bookmarks.forHeading(workspace.panelNote, text)), ...moveSectionEntries(at)]
  }
  function moveSectionEntries(at: number): MenuEntry[] {
    if (!viewport.touch) return []
    const targets = workspace.headings
      .map((heading, index) => ({ id: String(index), label: headingName(heading.text), index }))
      .filter((one) => movesSection(workspace.headings, at, one.index))
    if (!targets.length) return []
    return [
      {
        label: 'Move',
        icon: MoveVertical,
        run: () => {
          void (async () => {
            const { prompt } = await import('../../ui-kit/src/api')
            const to = await prompt.find({
              title: 'Move after',
              options: targets.map((one) => ({ id: one.id, label: one.label })),
              placeholder: 'Heading',
            })
            if (to !== null) onmovesection?.(at, Number(to))
          })()
        },
      },
    ]
  }
  function fold(row: OutlineRow) {
    if (row.kids) outlineFolds.toggle(note, row.key)
  }
  function press(event: MouseEvent, row: OutlineRow, line: number) {
    if (row.kids && onTwist(event)) fold(row)
    else jump(line)
  }
  function sideways(key: string, at: HTMLElement): boolean {
    const here = at.dataset.path
    if (here === undefined) return false
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return false
    const step = treeStep(
      key,
      rows.map((row) => ({ path: row.path, folder: row.kids, open: row.open })),
      here,
    )
    if (!step) return false
    const row = rows.find((one) => one.path === step.path)
    if (step.do === 'stand') list?.querySelector<HTMLElement>(`[data-path="${step.path}"]`)?.focus()
    else if (row) fold(row)
    return true
  }
  function full(event: PointerEvent) {
    const row = event.currentTarget
    if (!(row instanceof HTMLElement)) return
    const label = row.querySelector<HTMLElement>('.orden-row-label')
    if (label && label.scrollWidth > label.clientWidth + 1) row.title = label.textContent
    else row.removeAttribute('title')
  }
  $effect(() => {
    const here = list
    if (!here || holder < 0) return
    const soon = onceAFrame(() => {
      if (here.contains(document.activeElement)) return
      here.querySelector('.row.is-on')?.scrollIntoView({ block: 'nearest' })
    })
    soon()
    return () => soon.cancel()
  })
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

{#if workspace.headings.length}
  <ul
    bind:this={list}
    class="headings"
    role="tree"
    aria-label="Headings"
    use:roving={{
      rows: '.row',
      current: '.is-on',
      open: (row) => jump(Number(row.dataset.line ?? 0)),
      peek: (row) => {
        jump(Number(row.dataset.line ?? 0))
        row.focus()
      },
      menu: (row, at) => row.dispatchEvent(at),
      sideways,
    }}
  >
    {#each rows as row (row.index)}
      {@const text = headingName(row.heading.text)}
      {@const about = (event: MouseEvent) =>
        menu.show(event, headingMenu(row.index, row.heading.text), { title: text })}
      <li role="none">
        <button
          class="orden-row is-short row heading"
          class:is-on={row.index === holder}
          class:top={row.depth === 0}
          class:deep={row.depth > 1}
          class:above={dropAt === row.index && dropAbove}
          class:below={dropAt === row.index && !dropAbove}
          data-line={row.heading.line}
          data-path={row.path}
          role="treeitem"
          aria-level={row.depth + 1}
          aria-expanded={row.kids ? row.open : undefined}
          aria-selected={row.index === holder}
          style:--level={row.depth}
          draggable="true"
          onclick={(event) => press(event, row, row.heading.line)}
          oncontextmenu={about}
          onpointerenter={full}
          use:longPress={about}
          ondragstart={(event) => startSection(event, row.index)}
          use:dropOver={(event) => overSection(event, row.index)}
          ondragleave={() => (dropAt = null)}
          ondragend={endSection}
          ondrop={(event) => dropSection(event, row.index)}
        >
          {#if row.kids}
            <span class="twist" aria-hidden="true"><Twist open={row.open} /></span>
          {:else if nests}
            <span class="twist is-blank" aria-hidden="true"></span>
          {/if}
          {@render label(text)}
        </button>
      </li>
    {/each}
  </ul>
{/if}

{#if workspace.footnotes.length}
  <button
    class="orden-section notes-head"
    aria-expanded={!notesShut}
    onclick={() => outlineFolds.toggle(note, FOOTNOTES_KEY)}
  >
    Footnotes
    <span class="tail">
      <span class="count">{workspace.footnotes.length}</span>
      <span class="chevron"><Twist open={!notesShut} /></span>
    </span>
  </button>
  {#if !notesShut}
    <ul>
      {#each workspace.footnotes as one (one.id)}
        <li>
          <button class="orden-row is-short row note" class:is-quiet={!one.used} onclick={() => jump(one.line)}>
            <span class="orden-row-mark note-id">{one.id}</span>
            {@render label(one.text)}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/if}

{#if !workspace.headings.length && !workspace.footnotes.length}
  <p class="none">No headings</p>
{/if}

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .headings {
    padding-top: 2px;
  }
  .heading {
    position: relative;
    padding-inline-start: calc(var(--row-pad) + var(--level) * var(--row-indent));
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .heading.top {
    color: var(--text);
    font-weight: var(--weight-strong);
  }
  .heading.deep {
    color: var(--muted);
  }
  li:not(:first-child) > .heading.top {
    margin-top: 2px;
  }
  .heading.is-on {
    color: var(--active-file-text-color);
  }
  .heading.is-on::after {
    content: '';
    position: absolute;
    inset-block: 5px;
    inset-inline-start: 0;
    width: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
  .twist {
    position: relative;
    flex: none;
    align-self: stretch;
    display: grid;
    place-items: center;
    width: var(--icon-sm);
    margin-inline-start: -2px;
    color: var(--muted);
    opacity: 0.8;
  }
  .twist:not(.is-blank)::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline: calc(-1 * var(--space-1));
  }
  :global([data-touch]) .twist:not(.is-blank)::before {
    inset-inline: min(calc(-1 * var(--space-1)), calc((var(--icon-sm) - var(--touch-target)) / 2));
  }
  .twist :global(svg) {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .heading:hover .twist,
  .heading:focus-visible .twist,
  .heading[aria-expanded='false'] .twist {
    opacity: 1;
  }
  .heading.above::before,
  .heading.below::before {
    content: '';
    position: absolute;
    left: 4px;
    right: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
  .heading.above::before {
    top: -1px;
  }
  .heading.below::before {
    bottom: -1px;
  }
  @media (hover: hover) {
    .heading:hover {
      transform: translateX(2px);
    }
  }
  .note-id {
    align-self: start;
    margin-top: 0.3em;
    color: var(--accent);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .notes-head {
    width: 100%;
    border: none;
    background: none;
    text-align: start;
    cursor: default;
  }
  .notes-head:hover {
    color: var(--text);
  }
  .tail {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .chevron {
    display: block;
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  .none {
    margin: var(--space-4) 0 0;
    padding: 0 var(--row-pad);
    color: var(--muted);
    font-size: var(--text-row);
    text-align: center;
  }
</style>
