<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { addDays, addMonths } from '@orden/markdown/days'
  import { dayOf } from '../../platform/src/api'
  import { weekStart } from '../../week/src/api'
  import { dateOf, dayName, monthGrid, monthName, weekBounds, weekdayNames } from './calendar'
  import { eachMinute } from './minute'

  const {
    value,
    onpick,
    label = 'Choose a date',
    autofocus = false,
    fromToday = false,
  }: {
    value: string
    onpick: (iso: string) => void
    label?: string
    autofocus?: boolean
    fromToday?: boolean
  } = $props()
  const today = $derived.by(() => {
    eachMinute()
    return dayOf()
  })
  const passed = (iso: string) => fromToday && iso < today && iso !== value
  const first = $derived(weekStart())
  const names = $derived(weekdayNames(first))
  let cursor = $derived(dateOf(value) ? value : today)
  let grid = $state<HTMLElement>()
  const weeks = $derived(monthGrid(cursor, first))
  const titled = $derived(monthName(cursor))
  async function moveTo(iso: string) {
    cursor = iso
    await tick()
    grid?.querySelector<HTMLElement>(`[data-day="${iso}"]`)?.focus()
  }
  function stepped(key: string, shift: boolean, rtl: boolean): string | null {
    const days = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, ArrowUp: -7, ArrowDown: 7 }[key]
    if (days !== undefined) return addDays(cursor, days)
    const months = { PageUp: -1, PageDown: 1 }[key]
    if (months !== undefined) return addMonths(cursor, shift ? months * 12 : months)
    const week = weekBounds(cursor, first)
    return key === 'Home' ? week.from : key === 'End' ? week.to : null
  }
  function onkeydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const next = stepped(event.key, event.shiftKey, getComputedStyle(event.currentTarget).direction === 'rtl')
    if (next === null) return
    event.preventDefault()
    void moveTo(next)
  }
  let focusing = untrack(() => autofocus)
  function focusOnMount(node: HTMLElement, current: boolean) {
    if (!focusing || !current) return
    focusing = false
    node.focus()
  }
</script>

{#snippet turn(label: string, by: number, line: string)}
  <button type="button" class="orden-glyph turn" aria-label={label} onclick={() => (cursor = addMonths(cursor, by))}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d={line} /></svg>
  </button>
{/snippet}

<div class="calendar">
  <div class="head">
    {@render turn('Previous month', -1, 'M10 3L5 8l5 5')}
    <span class="month" aria-live="polite">{titled}</span>
    {@render turn('Next month', 1, 'M6 3l5 5-5 5')}
  </div>
  <table role="grid" aria-label="{label}, {titled}" bind:this={grid}>
    <thead>
      <tr>
        {#each names as name (name.long)}
          <th scope="col" abbr={name.long}><span aria-hidden="true">{name.short}</span></th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each weeks as week (week[0]?.iso)}
        <tr>
          {#each week as day (day.iso)}
            <td role="gridcell" aria-selected={day.iso === value}>
              <button
                type="button"
                class="day"
                class:outside={!day.inMonth}
                class:chosen={day.iso === value}
                class:today={day.iso === today}
                data-day={day.iso}
                tabindex={day.iso === cursor ? 0 : -1}
                aria-label={dayName(day.iso)}
                aria-current={day.iso === today ? 'date' : undefined}
                aria-disabled={passed(day.iso) || undefined}
                use:focusOnMount={day.iso === cursor}
                onclick={() => passed(day.iso) || onpick(day.iso)}
                {onkeydown}>{day.day}</button
              >
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .calendar {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2);
    font-family: var(--font-ui);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .turn {
    width: 28px;
    height: 28px;
  }
  .turn > svg {
    width: var(--icon-md);
    height: var(--icon-md);
  }
  .turn:dir(rtl) > svg {
    transform: scaleX(-1);
  }
  .month {
    flex: 1;
    color: var(--text-strong);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    text-align: center;
  }
  table {
    border-collapse: collapse;
    table-layout: fixed;
  }
  th {
    height: 24px;
    padding: 0;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: normal;
  }
  td {
    padding: 1px;
  }
  .day {
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .day:hover:not([aria-disabled='true']) {
      background: var(--accent-soft);
      color: var(--text-strong);
    }
  }
  .day.outside {
    color: var(--muted);
  }
  .day.today {
    border-color: var(--line-strong);
    color: var(--text-strong);
  }
  .day.chosen {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }
  :global([data-touch]) .calendar {
    padding-inline: 0;
  }
  :global([data-touch]) table {
    width: 100%;
  }
  :global([data-touch]) .turn {
    width: var(--touch-target);
    height: var(--touch-target);
  }
  :global([data-touch]) .day {
    width: 100%;
    height: var(--touch-target);
    margin: 0 auto;
    max-width: var(--touch-target);
    font-size: var(--touch-text);
  }
</style>
