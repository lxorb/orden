<script lang="ts">
  import MoveVertical from 'lucide/dist/esm/icons/move-vertical.mjs'
  import {
    carrySection,
    draggedSection,
    isSectionDrag,
    menu,
    type MenuEntry,
    type OutlineDrag,
    type outlineKit,
    Twist,
    viewport,
  } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'
  import { headingAt, lineOf, movesSection } from '../../documents/src/api'
  import { bookmarkEntry } from '../../row-menu/src/api'
  import { onMount } from 'svelte'
  import { FOOTNOTES_KEY, foldTool, outlineNote } from './outline-note.svelte'

  const {
    kit,
    shown,
    ongoto,
    onmovesection,
  }: {
    kit: Awaited<ReturnType<typeof outlineKit>>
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
  const folded = $derived(kit.outlineFolds().of(note))
  const notesShut = $derived(folded.has(FOOTNOTES_KEY))
  function foldAll() {
    const keep = [...folded].filter((key) => key === FOOTNOTES_KEY)
    kit.outlineFolds().set(note, foldTool.folded ? keep : [...keep, ...kit.foldable(workspace.headings)])
  }
  $effect(() => {
    foldTool.shown = kit.foldable(workspace.headings).length > 0
    foldTool.folded = kit.foldedAll(workspace.headings, folded)
    foldTool.run = foldAll
    return () => {
      foldTool.shown = false
    }
  })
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
  const drag: OutlineDrag = {
    get at() {
      return dropAt
    },
    get above() {
      return dropAbove
    },
    start: (index, event) => startSection(event, index),
    over: (index, event) => overSection(event, index),
    leave: () => (dropAt = null),
    end: endSection,
    drop: (index, event) => dropSection(event, index),
  }
  function open(index: number) {
    const heading = workspace.headings[index]
    if (heading) jump(heading.line)
  }
  function about(index: number, event: MouseEvent) {
    const heading = workspace.headings[index]
    if (heading) menu.show(event, headingMenu(index, heading.text), { title: headingName(heading.text) })
  }
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

{#if workspace.headings.length}
  <kit.OutlineTree
    doc={note}
    items={workspace.headings}
    {folded}
    place={current}
    label="Headings"
    name={headingName}
    ontoggle={(key: string) => kit.outlineFolds().toggle(note, key)}
    onopen={open}
    onmenu={about}
    {drag}
  />
{/if}

{#if workspace.footnotes.length}
  <button
    class="orden-section notes-head"
    aria-expanded={!notesShut}
    onclick={() => kit.outlineFolds().toggle(note, FOOTNOTES_KEY)}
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
