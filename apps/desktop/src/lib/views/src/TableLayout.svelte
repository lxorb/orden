<script lang="ts">
  import { keyElsewhere, menu, viewport } from '../../ui-kit/src/api'
  import { type Group, groupName, type Row } from '@orden/bases'
  import { untrack } from 'svelte'
  import { windowFor, ListView, tokenRow } from '../../windows/src/api'
  import Cell from './Cell.svelte'
  import { valueText } from './chips'
  import { columnMenu } from './column-menu'
  import { displayName, editorOf, typedIn } from './columns'
  import { draggable } from './drag.svelte'
  import { placed, setColumns, setColumnSize, setSort } from './edit'
  import { plain } from './inline'
  import type { Kit } from './kit'
  import { distinctKeys, placeOf } from './list-items'
  import { groupLabel, noteNames, propertyName, summaryName } from './words'
  import { keepFocus } from './keep-focus'

  const { kit }: { kit: Kit } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const columns = $derived(live.columns)
  const property = $derived(view?.groupBy?.property)
  const summaries = $derived(new Map(Object.entries(view?.summaries ?? {})))
  const summed = $derived(columns.some((column) => summaries.get(column)))
  type Line =
    | { kind: 'head'; id: string; label: string; count: number }
    | { kind: 'row'; id: string; row: Row }
    | { kind: 'sums'; id: string; group: Group }
  const fresh = $derived.by((): Line[] => {
    const out: Line[] = []
    const groups = live.answer?.groups ?? []
    const names = noteNames(groups.map((group) => group.key))
    const keyOf = distinctKeys()
    for (const group of groups) {
      const key = groupName(group.key)
      if (property !== undefined) {
        out.push({
          kind: 'head',
          id: `head:${key}`,
          label: groupLabel(property, group.key, live.today, names),
          count: group.rows.length,
        })
      }
      for (const row of group.rows) out.push({ kind: 'row', id: keyOf(row, key), row })
      if (property !== undefined && summed && group.rows.length) out.push({ kind: 'sums', id: `sums:${key}`, group })
    }
    return out
  })
  let at = $state.raw<{ line: Line; column: string; among: Line[]; edits: boolean } | null>(null)
  const editorAt = (column: string) => (live.base ? editorOf(live.base, column, live.rows) : 'none')
  const typable = (line: Line, column: string) =>
    line.kind === 'row' && typedIn(editorAt(column)) && kit.writes(line.row)
  const editing = $derived(at?.edits === true && typable(at.line, at.column))
  const lines = $derived.by(() => {
    if (!at || !editing) return fresh
    const now = new Map(fresh.map((line) => [line.id, line]))
    return at.among.map((line) => {
      const next = now.get(line.id)
      return next && placeOf(line, [line, next], [next]) === 0 ? next : line
    })
  })
  const tall = $derived(view?.orden.lines ?? 1)
  const frozen = $derived(Math.min(view?.orden.freeze ?? 0, columns.length))
  const widths = $derived.by((): Record<string, number> => {
    const said = view?.options.columnSize
    if (!said || typeof said !== 'object' || Array.isArray(said)) return {}
    return Object.fromEntries(Object.entries(said).filter((one): one is [string, number] => typeof one[1] === 'number'))
  })
  const widthOf = (column: string) => widths[column] ?? (column === 'task.text' || column === 'file.name' ? 280 : 150)
  const template = $derived(columns.map((column) => `${widthOf(column)}px`).join(' ') + ' 1fr')
  const stuck = $derived.by(() => {
    const out: number[] = []
    let at = 0
    for (const column of columns.slice(0, frozen)) {
      out.push(at)
      at += widthOf(column)
    }
    return out
  })
  let body = $state<HTMLElement>()
  const win = new ListView()
  $effect(() => {
    const box = body
    if (!box) return
    const touch = viewport.touch
    return untrack(() => win.follow(box, () => tokenRow(touch)))
  })
  const rowHeight = $derived(Math.round((win.row || 28) * (1 + (tall - 1) * 0.62)))
  const shown = $derived(
    windowFor({
      count: lines.length,
      height: rowHeight,
      top: win.top,
      room: win.room || 600,
      overscan: 10,
    }),
  )
  const chosen = $derived.by(() => {
    const line = at ? placeOf(at.line, at.among, lines) : -1
    const column = at ? columns.indexOf(at.column) : -1
    return line < 0 || column < 0 ? null : { line, column }
  })
  const cursor = $derived(chosen ?? { line: lines.findIndex((line) => line.kind === 'row'), column: 0 })
  function choose(index: number, place: number, edits = false) {
    const line = lines[index]
    const column = columns[place]
    if (line === undefined || column === undefined) return
    at = { line, column, among: lines, edits: edits && typable(line, column) }
  }
  function stop(line: Line, column: string) {
    if (at?.line.id === line.id && at.column === column) at = { ...at, edits: false }
  }
  function sortBy(column: string) {
    kit.change((base, index) =>
      setSort(base, index, ([first]) => {
        if (first?.property !== column) return [{ property: column, direction: 'ASC' }]
        return first.direction === 'ASC' ? [{ property: column, direction: 'DESC' }] : []
      }),
    )
  }
  function headMenu(event: MouseEvent, column: string) {
    const base = live.base
    if (!base) return
    menu.show(event, columnMenu(kit, column, columns, event), {
      title: propertyName(column, displayName(base, column)),
    })
  }
  function resize(event: PointerEvent, column: string) {
    event.preventDefault()
    event.stopPropagation()
    const start = event.clientX
    const was = widthOf(column)
    const cell = (event.currentTarget as HTMLElement).parentElement
    const drawn = cell?.style.width ?? ''
    const move = (one: PointerEvent) => {
      if (cell) cell.style.width = `${Math.max(60, was + one.clientX - start)}px`
    }
    const up = (one: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (one.type === 'pointercancel') {
        if (cell) cell.style.width = drawn
        return
      }
      const width = Math.max(60, Math.round(was + one.clientX - start))
      if (width !== was) kit.change((b, i) => setColumnSize(b, i, column, width))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  function reorder(event: PointerEvent, column: string) {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.grip')) return
    const startX = event.clientX
    let moved = false
    const heads = [
      ...((event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('.head') ?? []),
    ]
    const move = (one: PointerEvent) => {
      if (Math.abs(one.clientX - startX) > 6) moved = true
    }
    const up = (one: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!moved || one.type === 'pointercancel') return
      const target = heads.findIndex((head) => {
        const box = head.getBoundingClientRect()
        return one.clientX >= box.left && one.clientX < box.right
      })
      const beside = columns[target]
      if (beside === undefined || beside === column) return
      const after = target > columns.indexOf(column)
      const rows = live.rows
      kit.change((b, i) => setColumns(b, i, rows, (now) => placed(now, column, beside, after)))
      window.addEventListener('click', (click) => click.stopPropagation(), {
        capture: true,
        once: true,
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  function keydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (editing || keyElsewhere(event, event.currentTarget)) return
    const rowsAt = lines.length
    const move = (line: number, column: number) => {
      event.preventDefault()
      choose(Math.max(0, Math.min(rowsAt - 1, line)), Math.max(0, Math.min(columns.length - 1, column)))
      queueMicrotask(() => body?.querySelector<HTMLElement>('.cell.on')?.focus())
    }
    if (event.key === 'ArrowDown') move(cursor.line + 1, cursor.column)
    else if (event.key === 'ArrowUp') move(cursor.line - 1, cursor.column)
    else if (event.key === 'ArrowRight') move(cursor.line, cursor.column + 1)
    else if (event.key === 'ArrowLeft') move(cursor.line, cursor.column - 1)
    else if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault()
      choose(cursor.line, cursor.column, true)
    }
  }
  const summaryOf = (column: string, group?: Group) => {
    const value = (group ?? live.answer)?.summaries[column]
    return value === undefined ? '' : valueText(value, live.today)
  }
</script>

{#snippet sums(group?: Group)}
  {#each columns as column, place (column)}
    <div
      class="sum"
      class:stuck={place < frozen}
      class:edge={place === frozen - 1}
      style:inset-inline-start={place < frozen ? `${stuck[place]}px` : undefined}
      role="gridcell"
    >
      {#if summaries.get(column)}<span class="what">{summaryName(summaries.get(column) ?? '')}</span>
        {summaryOf(column, group)}{/if}
    </div>
  {/each}
{/snippet}

<div
  class="table"
  class:wraps={tall > 1}
  style:--columns={template}
  style:--line-height="{rowHeight}px"
  style:--lines={tall}
  role="grid"
  aria-label={view?.name ?? ''}
>
  <div class="heads" role="row">
    {#each columns as column, place (column)}
      {@const sort = view?.sort.find((one) => one.property === column)}
      <div
        class="head"
        class:stuck={place < frozen}
        class:edge={place === frozen - 1}
        style:inset-inline-start={place < frozen ? `${stuck[place]}px` : undefined}
        role="columnheader"
        tabindex="-1"
        aria-sort={sort ? (sort.direction === 'ASC' ? 'ascending' : 'descending') : 'none'}
        onpointerdown={(event) => reorder(event, column)}
        oncontextmenu={(event) => headMenu(event, column)}
      >
        <button type="button" class="name" disabled={!kit.writable} onclick={() => sortBy(column)}>
          {propertyName(column, live.base ? displayName(live.base, column) : undefined)}
          {#if sort}<span class="arrow" aria-hidden="true">{sort.direction === 'ASC' ? '↑' : '↓'}</span>{/if}
        </button>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <span class="grip" onpointerdown={(event) => resize(event, column)}></span>
      </div>
    {/each}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="body"
    bind:this={body}
    role="rowgroup"
    tabindex="-1"
    use:keepFocus={() => () => body?.querySelector<HTMLElement>('.cell.on') ?? null}
    onkeydown={keydown}
    style:padding-top="{shown.above}px"
    style:padding-bottom="{shown.below}px"
  >
    {#each lines.slice(shown.first, shown.last + 1) as line, offset (line.id)}
      {@const index = shown.first + offset}
      {#if line.kind === 'head'}
        <div class="orden-section group" role="row">
          <span>{line.label}</span><span>{line.count}</span>
        </div>
      {:else if line.kind === 'sums'}
        <div class="line sums" role="row">{@render sums(line.group)}</div>
      {:else if line.kind === 'row'}
        {@const tone = live.colourOf(line.row)}
        <div
          class="line"
          class:toned={tone !== null}
          style:--row-tone={tone}
          role="row"
          use:draggable={{
            row: line.row,
            label: line.row.task ? plain(line.row.task.text) : line.row.file.basename,
          }}
        >
          {#each columns as column, place (column)}
            {@const on = chosen?.line === index && chosen.column === place}
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <div
              class="cell"
              class:on
              class:stuck={place < frozen}
              class:edge={place === frozen - 1}
              style:inset-inline-start={place < frozen ? `${stuck[place]}px` : undefined}
              role="gridcell"
              tabindex={cursor.line === index && cursor.column === place ? 0 : -1}
              onclick={() => {
                if (!(on && editing)) choose(index, place, on)
              }}
              ondblclick={() => {
                if (!(on && editing)) choose(index, place, true)
              }}
            >
              <Cell
                row={line.row}
                property={column}
                editor={editorAt(column)}
                {kit}
                editing={on && editing}
                onstop={() => stop(line, column)}
              />
            </div>
          {/each}
        </div>
      {/if}
    {/each}
  </div>

  {#if summed}
    <div class="sums total" role="row">{@render sums()}</div>
  {/if}
</div>

<style>
  .table {
    display: flex;
    flex-direction: column;
    min-width: min-content;
    font-family: var(--font-ui);
    font-size: var(--text-row);
  }
  .heads,
  .line,
  .sums {
    display: grid;
    grid-template-columns: var(--columns);
  }
  .heads {
    position: sticky;
    top: 0;
    z-index: var(--z-raised);
    border-bottom: 1px solid var(--line);
    background: var(--bg);
  }
  .head {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
    height: var(--row-height);
    border-inline-end: 1px solid var(--line);
  }
  .name {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 var(--space-2);
    overflow: hidden;
    border: none;
    background: none;
    color: var(--muted-strong);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @media (hover: hover) {
    .name:hover {
      color: var(--text-strong);
    }
  }
  .name:disabled {
    opacity: 1;
    cursor: default;
  }
  .arrow {
    margin-inline-start: 0.3em;
    color: var(--accent);
  }
  .grip {
    position: absolute;
    inset-block: 0;
    inset-inline-end: -3px;
    width: 6px;
    cursor: col-resize;
    touch-action: none;
  }
  .line {
    height: var(--line-height, var(--row-height));
    border-bottom: 1px solid var(--line);
    background: var(--bg);
  }
  .line.toned {
    background: color-mix(in srgb, var(--row-tone) 14%, var(--bg));
  }
  .stuck {
    position: sticky;
    z-index: var(--z-raised);
    background: inherit;
  }
  .heads .stuck {
    background: var(--bg);
  }
  .edge {
    box-shadow: 1px 0 0 var(--line-strong);
  }
  .wraps .cell {
    align-items: flex-start;
    padding-block: var(--space-1);
    white-space: normal;
  }
  .wraps .cell :global(.shown),
  .wraps .cell :global(.words) {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines);
    line-clamp: var(--lines);
    white-space: normal;
  }
  .cell {
    display: flex;
    align-items: center;
    min-width: 0;
    padding: 0 var(--space-2);
    border-inline-end: 1px solid var(--line);
    color: var(--text);
    outline-offset: -2px;
  }
  .cell.on {
    box-shadow: inset 0 0 0 1.5px var(--accent);
  }
  .group {
    height: var(--row-height);
    margin: 0;
  }
  .sums {
    background: var(--bg);
    border-top: 1px solid var(--line-strong);
    color: var(--muted-strong);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .sum {
    padding: var(--space-1) var(--space-2);
    text-align: end;
  }
  .what {
    color: var(--muted);
  }
  .line:global(.is-carried) {
    opacity: 0.4;
  }
</style>
