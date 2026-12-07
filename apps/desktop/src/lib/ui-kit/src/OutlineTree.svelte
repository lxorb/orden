<script lang="ts" generics="T extends Leveled & { meta?: string }">
  import { onceAFrame } from '../../platform/src/api'
  import { scrollerOf } from './viewport.svelte'
  import { dropOver } from './drag-paths'
  import { longPress } from './longpress'
  import { foldable, holderOf, type Leveled, type OutlineDrag, type OutlineRow, outlineRows } from './outline-rows'
  import { roving } from './roving'
  import { onTwist, treeStep } from './tree-keys'
  import Twist from './Twist.svelte'

  const {
    doc,
    items,
    folded,
    place,
    label,
    name = (text: string) => text,
    ontoggle,
    onopen,
    onmenu,
    drag,
  }: {
    doc: string
    items: readonly T[]
    folded: ReadonlySet<string>
    place: number
    label: string
    name?: (text: string) => string
    ontoggle: (key: string) => void
    onopen: (index: number) => void
    onmenu?: ((index: number, event: MouseEvent) => void) | undefined
    drag?: OutlineDrag | undefined
  } = $props()
  const rows = $derived(outlineRows(items, folded))
  const nests = $derived(foldable(items).length > 0)
  const holder = $derived(holderOf(rows, place))
  let list = $state<HTMLElement>()
  function fold(row: OutlineRow<T>) {
    if (row.kids) ontoggle(row.key)
  }
  function press(event: MouseEvent, row: OutlineRow<T>) {
    if (row.kids && onTwist(event)) fold(row)
    else onopen(row.index)
  }
  const indexOf = (row: HTMLElement) => Number(row.dataset.index ?? -1)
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
    const words = row.querySelector<HTMLElement>('.orden-row-label')
    if (words && words.scrollWidth > words.clientWidth + 1) row.title = words.textContent
    else row.removeAttribute('title')
  }
  let shownDoc: string | null = null
  $effect.pre(() => {
    const here = list
    if (!here || doc === shownDoc) return
    shownDoc = doc
    const box = scrollerOf(here)
    if (box) box.scrollTop = 0
  })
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

<ul
  bind:this={list}
  class="outline-tree"
  role="tree"
  aria-label={label}
  use:roving={{
    rows: '.row',
    current: '.is-on',
    open: (row) => onopen(indexOf(row)),
    peek: (row) => {
      onopen(indexOf(row))
      row.focus()
    },
    menu: (row, at) => row.dispatchEvent(at),
    sideways,
  }}
>
  {#each rows as row (row.index)}
    {@const about = (event: MouseEvent) => onmenu?.(row.index, event)}
    {@const nothing = () => undefined}
    <li role="none">
      <button
        class="orden-row is-short row heading"
        class:is-on={row.index === holder}
        class:top={row.depth === 0}
        class:deep={row.depth > 1}
        class:above={drag?.at === row.index && drag.above}
        class:below={drag?.at === row.index && !drag.above}
        data-index={row.index}
        data-path={row.path}
        role="treeitem"
        aria-level={row.depth + 1}
        aria-expanded={row.kids ? row.open : undefined}
        aria-selected={row.index === holder}
        style:--level={row.depth}
        draggable={drag ? 'true' : undefined}
        onclick={(event) => press(event, row)}
        oncontextmenu={onmenu ? about : undefined}
        onpointerenter={full}
        use:longPress={onmenu ? about : nothing}
        ondragstart={drag ? (event) => drag.start(row.index, event) : undefined}
        use:dropOver={drag ? (event: DragEvent) => drag.over(row.index, event) : nothing}
        ondragleave={drag ? () => drag.leave() : undefined}
        ondragend={drag ? () => drag.end() : undefined}
        ondrop={drag ? (event) => drag.drop(row.index, event) : undefined}
      >
        {#if row.kids}
          <span class="twist" aria-hidden="true"><Twist open={row.open} /></span>
        {:else if nests}
          <span class="twist is-blank" aria-hidden="true"></span>
        {/if}
        <span class="orden-row-label" dir="auto">{name(row.heading.text)}</span>
        {#if row.heading.meta !== undefined}<span class="orden-row-meta">{row.heading.meta}</span>{/if}
      </button>
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 2px 0 0;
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
</style>
