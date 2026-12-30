<script lang="ts">
  import ArrowDownToLine from 'lucide/dist/esm/icons/arrow-down-to-line.mjs'
  import ArrowUpToLine from 'lucide/dist/esm/icons/arrow-up-to-line.mjs'
  import Merge from 'lucide/dist/esm/icons/merge.mjs'
  import Replace from 'lucide/dist/esm/icons/replace.mjs'
  import Split from 'lucide/dist/esm/icons/split.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { untrack } from 'svelte'
  import { dayOf, instantAt, localDate, midnightOf } from '../../platform/src/api'
  import { BackLayer, DIVIDER, longPress, menu, type MenuEntry } from '../../ui-kit/src/api'
  import { BottomSheet, tick } from '../../ui-controls/src/api'
  import ActivityFind from './ActivityFind.svelte'
  import ActivityLayer from './ActivityLayer.svelte'
  import BlockEditor from './BlockEditor.svelte'
  import Chip from './Chip.svelte'
  import { daysAfter, MINUTE, ticking } from './days'
  import { type BlockAct, edited } from './edit'
  import { lander } from './landing'
  import { clock, length } from './look'
  import type { Minute } from './minutes'
  import { type Row, daysOf } from './rows'
  import { mergeBlocks, placeBlock, rangeTotals, removeBlock, setActivity, splitBlock } from './schedule'
  import { Selection } from '../../tree/src/api'
  import { undoToast } from '../../undo-toast/src/api'
  import { time } from './time.svelte'

  const {
    from,
    to,
    now,
    minutes,
    untracked,
    single = false,
    phone = false,
    only: shownOnly = null,
    lands = false,
    onmanage,
  }: {
    from: number
    to: number
    now: number
    minutes: readonly Minute[]
    untracked: boolean
    single?: boolean
    phone?: boolean
    only?: string | null
    lands?: boolean
    onmanage: () => void
  } = $props()
  interface Asking {
    anchor: HTMLElement
    chosen: string | null
    pick: (activity: string) => void
  }
  const STEP = 5 * MINUTE
  const kept = $derived(shownOnly === null ? time.spans : time.spans.filter((one) => one.activity === shownOnly))
  const days = $derived(daysOf(kept, shownOnly === null ? minutes : [], from, to, now, untracked && shownOnly === null))
  const blocks = $derived(
    days.flatMap((one) =>
      one.rows.flatMap((row) => (row.kind === 'block' ? [{ day: one.day, id: row.span.id, row }] : [])),
    ),
  )
  const picking = new Selection()
  let open = $state(false)
  let asking = $state.raw<Asking | null>(null)
  let list = $state<HTMLElement | null>(null)
  let selecting = $state(false)
  const land = lander()
  $effect(() => {
    const day = from
    const at = list
    if (lands && at && time.ready) return untrack(() => land(at, day, now))
  })
  const order = $derived(blocks.map((one) => one.id))
  const only = $derived(picking.paths.length === 1 ? (picking.paths[0] ?? null) : null)
  const totalOf = (day: number) => rangeTotals(kept, minutes, day, daysAfter(day, 1), now, { untracked }).ms
  const round = (at: number) => Math.round(at / STEP) * STEP
  $effect(() => {
    const live = order
    if (picking.paths.some((id) => !live.includes(id))) picking.keepOnly((id) => live.includes(id))
  })
  function actsOf(id: string): BlockAct[] {
    const at = blocks.findIndex((one) => one.id === id)
    const joined = [
      { label: 'Merge with previous', icon: ArrowUpToLine, other: blocks[at - 1] },
      { label: 'Merge with next', icon: ArrowDownToLine, other: blocks[at + 1] },
    ].flatMap(({ label, icon, other }) =>
      other && other.day === blocks[at]?.day
        ? [{ label, icon, run: () => edited(mergeBlocks(time.spans, id, other.id, now), 'moved') }]
        : [],
    )
    return [
      { label: 'Split', icon: Split, run: () => split(id) },
      ...joined,
      { label: 'Delete', icon: Trash2, danger: true, run: () => remove([id]) },
    ]
  }
  $effect(() => {
    if (selecting && !picking.paths.length) selecting = false
  })
  const press = (node: HTMLElement, id: string) => (phone ? longPress(node, () => pressed(id)) : undefined)
  function pressed(id: string) {
    tick()
    undoToast.dismiss()
    if (!selecting) picking.clear()
    selecting = true
    open = false
    picking.toggle(id)
  }
  function choose(id: string | null, editing = true) {
    if (id === null) picking.clear()
    else picking.select(id)
    open = id !== null && editing
  }
  function clicked(event: MouseEvent, id: string) {
    if (phone && selecting) picking.toggle(id)
    else if (event.shiftKey) picking.range(id, order)
    else if (event.metaKey || event.ctrlKey) picking.toggle(id)
    else {
      const again = only === id && open
      choose(again ? null : id)
      return
    }
    open = false
  }
  function ask(anchor: EventTarget | null, chosen: string | null, pick: (activity: string) => void) {
    if (!(anchor instanceof HTMLElement)) return
    asking = asking?.anchor === anchor && !phone ? null : { anchor, chosen, pick }
  }
  function picked(activity: string) {
    const one = asking
    asking = null
    one?.pick(activity)
  }
  function changeOf(id: string, anchor: EventTarget | null) {
    ask(anchor, time.span(id)?.activity ?? null, (activity) =>
      edited(setActivity(time.spans, id, activity), 'scheduled'),
    )
  }
  function fill(anchor: EventTarget | null, start: number, end: number) {
    ask(anchor, null, (activity) => {
      const id = crypto.randomUUID()
      edited(placeBlock(time.spans, start, end, activity, now, id), 'scheduled')
      choose(id, false)
    })
  }
  function addAfter(anchor: EventTarget | null, day: number, rows: readonly Row[]) {
    const last = [...rows].reverse().find((one) => one.kind === 'block')
    const today = day === midnightOf(now)
    const end =
      today && !last
        ? round(now)
        : Math.min(round((last?.to ?? instantAt(dayOf(day), '09:00')) + 30 * MINUTE), daysAfter(day, 1))
    fill(anchor, last?.to ?? end - 30 * MINUTE, end)
  }
  function split(id: string) {
    const span = time.span(id)
    if (!span) return
    const end = span.end ?? now
    const at = round(span.start + (end - span.start) / 2)
    edited(splitBlock(time.spans, id, at, now), 'scheduled')
    choose(id)
  }
  function adjacent(ids: readonly string[]): string[] | null {
    const at = ids.map((id) => order.indexOf(id)).sort((one, other) => one - other)
    if (at.length < 2 || at.some((one, index) => index > 0 && one !== (at[index - 1] ?? 0) + 1)) return null
    const run = at.map((index) => blocks[index])
    return run.every((one) => one?.day === run[0]?.day) ? run.map((one) => one?.id ?? '') : null
  }
  function mergeAll(ids: readonly string[]) {
    const run = adjacent(ids)
    const first = run?.[0]
    const last = run?.at(-1)
    if (!first || !last) return
    edited(mergeBlocks(time.spans, first, last, now), 'moved')
    choose(phone ? null : first, false)
  }
  function remove(ids: readonly string[]) {
    if (!ids.length) return
    const at = ids.reduce((most, id) => Math.max(most, order.indexOf(id)), -1)
    const stays = (id: string) => !ids.includes(id)
    const next = order.slice(at + 1).find(stays) ?? order.filter(stays).at(-1) ?? null
    if (next && list?.contains(document.activeElement)) focusOn(next)
    edited(
      ids.flatMap((id) => removeBlock(time.spans, id)),
      'deleted',
    )
    choose(phone ? null : next, false)
  }
  function rowMenu(event: MouseEvent, id: string) {
    event.preventDefault()
    if (phone) return
    if (!picking.has(id)) choose(id, false)
    const many = picking.paths.length > 1 ? [...picking.paths] : null
    if (many) {
      const run = adjacent(many)
      menu.show(
        'app',
        event,
        [
          ...(run ? [{ label: `Merge ${String(run.length)} blocks`, icon: Merge, run: () => mergeAll(run) }] : []),
          ...(run ? [DIVIDER] : []),
          { label: `Delete ${String(many.length)} blocks`, icon: Trash2, danger: true, run: () => remove(many) },
        ],
        { title: `${String(many.length)} blocks` },
      )
      return
    }
    const anchor = list?.querySelector(`[data-time-block="${CSS.escape(id)}"] [data-time-chip]`) ?? null
    const items: MenuEntry[] = [
      { label: 'Change activity', icon: Replace, run: () => changeOf(id, anchor) },
      ...actsOf(id).flatMap((act) => (act.danger ? [DIVIDER, act] : [act])),
    ]
    menu.show('app', event, items, { title: 'Block' })
  }
  function focusOn(id: string) {
    list?.querySelector<HTMLElement>(`[data-time-block="${CSS.escape(id)}"] .body`)?.focus()
  }
  function keyed(event: KeyboardEvent) {
    const from = event.target instanceof Element ? event.target : null
    if (from?.closest('input, textarea, select, [contenteditable]')) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const here = from?.closest<HTMLElement>('[data-time-block]')?.dataset.timeBlock ?? null
    const going = picking.meant(here)
    const current = here ?? only ?? picking.paths.at(-1) ?? null
    const at = current === null ? -1 : order.indexOf(current)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = order[Math.max(0, Math.min(order.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      if (event.shiftKey && current !== null) picking.extend(current, next, order)
      else choose(next, open)
      focusOn(next)
    } else if (event.key === 'Escape' && picking.paths.length) {
      event.preventDefault()
      if (open) open = false
      else choose(null)
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && going.length) {
      event.preventDefault()
      remove(going)
    }
  }
  const dayName = (day: number) => localDate(day, { weekday: 'long', day: 'numeric', month: 'long' })
</script>

<BackLayer open={phone && selecting} onback={() => choose(null)} />
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="blocks" class:phone bind:this={list} onkeydown={keyed} data-time-blocks data-rows=".body">
  {#if !days.length}
    <p class="empty">Nothing tracked in this range</p>
  {/if}
  {#each days as one (one.day)}
    {@const last = one.rows.at(-1)}
    <section class="day" data-time-day={one.day}>
      {#if !single}
        <h3 class="head">
          <span>{dayName(one.day)}</span>
          <span class="total">{length(totalOf(one.day))}</span>
        </h3>
      {/if}
      <div class="rows">
        {#each one.rows as row (row.kind === 'block' ? row.span.id : `${row.kind}-${row.from}`)}
          {#if row.kind === 'block'}
            {@const id = row.span.id}
            {@const running = row.span.end === null}
            <div class="line">
              <span class="clock">{clock(row.from)}</span>
              <div
                class="orden-over block"
                class:on={picking.has(id)}
                class:running
                data-time-block={id}
                oncontextmenu={(event) => rowMenu(event, id)}
                use:press={id}
              >
                <Chip activity={row.span.activity} onclick={(event: MouseEvent) => changeOf(id, event.currentTarget)} />
                <button
                  type="button"
                  class="orden-press is-bare body orden-acts is-beside"
                  aria-pressed={picking.has(id)}
                  aria-expanded={only === id && open}
                  onclick={(event) => clicked(event, id)}
                >
                  <span class="long">{running ? ticking(now - row.from) : length(row.to - row.from)}</span>
                </button>
                {#if !phone}<button
                    type="button"
                    class="orden-glyph more"
                    aria-label="More"
                    title="More"
                    aria-haspopup="menu"
                    onclick={(event) => rowMenu(event, id)}>⋯</button
                  >{/if}
              </div>
            </div>
            {#if only === id && open && !phone}
              <BlockEditor span={row.span} {now} acts={actsOf(id)} onclose={() => (open = false)} />
            {/if}
          {:else if row.kind === 'unset'}
            <div class="line">
              <span class="clock">{clock(row.from)}</span>
              <div class="orden-over block unset" data-time-unset>
                <span class="word">Not set</span>
                <button
                  type="button"
                  class="orden-chip choose"
                  onclick={(event) => fill(event.currentTarget, row.from, row.to)}>Choose activity</button
                >
                <span class="long">{length(row.to - row.from)}</span>
              </div>
            </div>
          {:else if row.kind === 'gap' && shownOnly === null}
            <div class="line gap">
              <span class="clock">{clock(row.from)}</span>
              <button
                type="button"
                class="orden-press add-gap"
                data-time-gap
                onclick={(event) => fill(event.currentTarget, row.from, row.to)}><span>+ Add</span></button
              >
            </div>
          {:else if row.kind === 'night'}
            <div class="line night" aria-hidden="true"><span class="clock"></span><span class="hair"></span></div>
          {/if}
        {/each}
        {#if last !== undefined || shownOnly === null}
          <div class="line end">
            <span class="clock"
              >{!last ? '' : last.kind === 'block' && last.span.end === null ? 'now' : clock(last.to)}</span
            >
            {#if shownOnly === null && (last?.to ?? 0) < daysAfter(one.day, 1)}
              <button
                type="button"
                class="orden-press block add"
                aria-label="Add block"
                title="Add block"
                aria-haspopup="listbox"
                data-time-add
                onclick={(event) => addAfter(event.currentTarget, one.day, one.rows)}
                ><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg></button
              >
            {/if}
          </div>
        {/if}
      </div>
    </section>
  {/each}
</div>
{#if phone}
  {@const chosen = only !== null && open ? (blocks.find((one) => one.id === only) ?? null) : null}
  <BottomSheet source="app" open={chosen !== null} label="Block" onclose={() => (open = false)} lands>
    {#each chosen ? [chosen] : [] as one (one.id)}
      <BlockEditor
        span={one.row.span}
        {now}
        acts={actsOf(one.id)}
        onclose={() => (open = false)}
        onactivity={(event: MouseEvent) => changeOf(one.id, event.currentTarget)}
      />
      <button type="button" class="orden-row is-quiet select" data-time-select onclick={() => pressed(one.id)}
        >Select blocks</button
      >
    {/each}
  </BottomSheet>
  <BottomSheet source="app" open={asking !== null} label="Activity" onclose={() => (asking = null)} lands>
    {#if asking}
      <h2 class="sheet-title">Activity</h2>
      <ActivityFind focus={false} chosen={asking.chosen} onpick={picked} onescape={() => (asking = null)} />
      <button type="button" class="orden-row is-quiet select" onclick={() => ((asking = null), onmanage())}
        >Edit activities</button
      >
    {/if}
  </BottomSheet>
  {#if selecting}
    {@const run = adjacent(picking.paths)}
    <div class="picked" role="toolbar" aria-label="Selected blocks" data-time-picked>
      <span class="count">{picking.paths.length}</span>
      {#if run}<button type="button" class="orden-chip" onclick={() => mergeAll(run)}>Merge</button>{/if}
      <button
        type="button"
        class="orden-chip is-danger"
        data-time-picked-delete
        onclick={() => remove([...picking.paths])}>Delete</button
      >
      <button type="button" class="orden-chip" onclick={() => choose(null)}>Done</button>
    </div>
  {/if}
{:else if asking}
  <ActivityLayer
    from={asking.anchor}
    chosen={asking.chosen}
    onpick={picked}
    {onmanage}
    onclose={() => (asking = null)}
  />
{/if}

<style>
  .phone .block {
    min-height: var(--touch-row);
  }
  .phone :global(button[data-time-chip]) {
    position: relative;
    isolation: isolate;
    height: var(--touch-target);
    border: none;
    background: none;
  }
  .phone :global(button[data-time-chip])::before {
    content: '';
    position: absolute;
    inset: calc((var(--touch-target) - 36px) / 2) 0;
    z-index: var(--z-under);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--tint) 18%, transparent);
  }
  .phone :global(button[data-time-chip].none)::before {
    border: 1px dashed var(--line-strong);
    background: none;
  }
  .sheet-title {
    margin: 0 0 var(--space-2);
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .select {
    width: 100%;
    min-height: var(--touch-target);
    margin-top: var(--space-2);
  }
  .picked {
    position: fixed;
    left: calc(var(--space-4) + var(--inset-left));
    right: calc(var(--space-4) + var(--inset-right));
    bottom: calc(var(--inset-bottom) + var(--touch-row) + var(--space-5));
    z-index: var(--z-raised);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-lg);
  }
  .picked .count {
    flex: 1;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
  }
  .picked :global(button) {
    min-height: var(--touch-target);
    min-width: var(--touch-target);
  }
  .blocks {
    container: time-blocks / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
    padding-top: var(--space-2);
  }
  @container time-blocks (max-width: 22rem) {
    .blocks:not(.phone) .word {
      display: none;
    }
    .block {
      position: relative;
    }
    .more {
      position: absolute;
      inset-inline-end: var(--space-1);
    }
    .blocks:not(.phone) .block:is(.on, :hover, :has(.more:focus-visible)) .long {
      opacity: 0;
    }
  }
  .empty {
    margin: var(--space-4) 0;
    color: var(--muted);
    text-align: center;
  }
  .head {
    position: sticky;
    top: 0;
    z-index: var(--z-raised);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin: 0 0 var(--space-2);
    padding: var(--space-2) 0;
    background: var(--bg);
    color: var(--text-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }
  .total {
    font-variant-numeric: tabular-nums;
  }
  .rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .line {
    display: grid;
    grid-template-columns: 3.5rem minmax(0, 1fr);
    align-items: start;
    min-width: 0;
  }
  .clock {
    padding-top: var(--space-half);
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    translate: 0 -0.55em;
  }
  .block {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    min-height: 44px;
    padding: 0 var(--space-2) 0 var(--space-3);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
    cursor: default;
  }
  @media (hover: hover) {
    .block:hover .more {
      opacity: 1;
    }
  }
  .block.on {
    border-color: var(--accent);
  }
  :global([data-touch]) .block {
    min-height: var(--touch-row);
  }
  .body {
    flex: 1 0 auto;
    align-self: stretch;
    align-items: center;
    min-width: 0;
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    cursor: default;
  }
  :global([data-touch]) .body {
    align-self: center;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
  }
  .long {
    white-space: nowrap;
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .running .long {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .more {
    flex: none;
    opacity: 0;
  }
  .block.on .more {
    opacity: 1;
  }
  :global([data-touch]) .more {
    display: none;
  }
  .unset {
    border: 1px dashed var(--line-strong);
    background: none;
    box-shadow: none;
  }
  .unset .long {
    margin-inline-start: auto;
  }
  .word {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .choose {
    flex: none;
  }
  .add-gap {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: transparent;
    font: inherit;
    font-size: var(--text-xs);
    cursor: default;
  }
  .add-gap:focus-visible {
    color: var(--muted-strong);
  }
  :global([data-touch]) .add-gap {
    height: var(--touch-target);
    color: var(--muted-strong);
  }
  .night .hair {
    height: 1px;
    margin: var(--space-1) 0;
    background: var(--line);
  }
  .end {
    min-height: 0;
  }
  .add {
    justify-content: center;
    padding: 0;
    width: 100%;
    border: 1px dashed var(--line-strong);
    background: none;
    box-shadow: none;
    color: var(--muted);
    font: inherit;
  }
  .add svg {
    width: var(--icon-sm);
    height: var(--icon-sm);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
</style>
