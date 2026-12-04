<script lang="ts">
  import ArrowDownToLine from 'lucide/dist/esm/icons/arrow-down-to-line.mjs'
  import ArrowUpToLine from 'lucide/dist/esm/icons/arrow-up-to-line.mjs'
  import SplitMark from 'lucide/dist/esm/icons/split.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import type { IconNode } from 'lucide'
  import { cubicOut } from 'svelte/easing'
  import { dur, fade, midnightOf, slide } from '../../platform/src/api'
  import { TimeField } from '../../ui-controls/src/api'
  import { Cross } from '../../ui-kit/src/api'
  import ActivityMark from './ActivityMark.svelte'
  import { atClock, clockOf, daysAfter } from './days'
  import { edited } from './edit'
  import { length, nameOf } from './look'
  import type { Span } from './records'
  import { resizeBlock } from './schedule'
  import { time } from './time.svelte'

  const {
    span,
    now,
    bare = false,
    hasBefore,
    hasAfter,
    onsplit,
    onmerge,
    ondelete,
    onclose,
    onactivity,
  }: {
    span: Span
    now: number
    bare?: boolean
    hasBefore: boolean
    hasAfter: boolean
    onsplit: () => void
    onmerge: (which: 'before' | 'after') => void
    ondelete: () => void
    onclose: () => void
    onactivity?: ((event: MouseEvent) => void) | undefined
  } = $props()
  const NEXT_MARK = 'M4.8 2.2 9.1 6.5l-4.3 4.3'
  const acts = $derived([
    { label: 'Split', icon: SplitMark, run: onsplit, danger: false },
    ...(hasBefore
      ? [{ label: 'Merge with previous', icon: ArrowUpToLine, run: () => onmerge('before'), danger: false }]
      : []),
    ...(hasAfter
      ? [{ label: 'Merge with next', icon: ArrowDownToLine, run: () => onmerge('after'), danger: false }]
      : []),
    { label: 'Delete', icon: Trash2, run: ondelete, danger: true },
  ] satisfies { label: string; icon: IconNode; run: () => void; danger: boolean }[])
  const end = $derived(span.end ?? now)
  function moved(which: 'start' | 'end', value: string) {
    const base = midnightOf(span.start)
    const at = atClock(base, value)
    if (at === null) return
    if (which === 'start') {
      edited(resizeBlock(time.spans, span.id, at, end, now), 'moved')
      return
    }
    const until = at <= span.start ? atClock(daysAfter(base, 1), value) : at
    if (until !== null) edited(resizeBlock(time.spans, span.id, span.start, until, now), 'moved')
  }
</script>

<div class="wrap" class:bare transition:slide={{ duration: dur(bare ? 0 : 200), easing: cubicOut }}>
  <div class="editor" data-time-editor transition:fade={{ duration: dur(200), easing: cubicOut }}>
    {#if bare}
      <div class="head">
        <button
          type="button"
          class="orden-row what"
          data-time-editor-activity
          aria-haspopup="dialog"
          onclick={onactivity}
        >
          <ActivityMark activity={span.activity} size={20} />
          <span class="orden-row-label" dir="auto">{nameOf(span.activity, 'Choose activity')}</span>
          <svg class="next" viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
        </button>
        <button type="button" class="orden-glyph" aria-label="Close" title="Close" onclick={onclose}><Cross /></button>
      </div>
    {/if}
    <div class="clocks">
      <TimeField
        label="Start"
        value={clockOf(span.start)}
        clearable={false}
        onchange={(next: string) => moved('start', next)}
      />
      <span class="to" aria-hidden="true">to</span>
      {#if span.end === null}
        <span class="orden-field is-value is-read nowish">now</span>
      {:else}
        <TimeField
          label="End"
          value={clockOf(span.end)}
          clearable={false}
          onchange={(next: string) => moved('end', next)}
        />
      {/if}
      <span class="long">{length(end - span.start)}</span>
    </div>
    {#if bare}
      <div class="list">
        {#each acts as act (act.label)}
          <button type="button" class="orden-row act" class:is-danger={act.danger} onclick={act.run}>
            <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
              {#each act.icon as [tag, attrs], index (index)}
                <svelte:element this={tag} {...attrs} />
              {/each}
            </svg>
            <span class="orden-row-label">{act.label}</span>
          </button>
        {/each}
      </div>
    {:else}
      <button type="button" class="orden-glyph shut" aria-label="Close" title="Close" onclick={onclose}
        ><Cross /></button
      >
      <div class="acts">
        <button type="button" class="orden-chip" onclick={onsplit}>Split</button>
        {#if hasBefore}<button type="button" class="orden-chip" onclick={() => onmerge('before')}
            >Merge with previous</button
          >{/if}
        {#if hasAfter}<button type="button" class="orden-chip" onclick={() => onmerge('after')}>Merge with next</button
          >{/if}
        <button type="button" class="orden-action is-danger delete" onclick={ondelete}>Delete</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .wrap {
    padding-bottom: var(--space-2);
  }
  .bare .editor {
    margin: 0;
    padding: 0;
    border: none;
    background: none;
    box-shadow: none;
  }
  .bare .editor {
    gap: var(--space-4);
  }
  .bare :global(button) {
    min-height: var(--touch-target);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .what {
    flex: 1;
    min-width: 0;
    margin-inline-start: calc(-1 * var(--touch-pad));
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .next {
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .bare .clocks {
    padding-inline-end: 0;
  }
  .list {
    display: flex;
    flex-direction: column;
    border-radius: var(--card-radius);
    background: var(--bg);
    overflow: hidden;
  }
  .list > :not(:first-child) {
    box-shadow: inset 0 1px var(--line);
  }
  .act {
    --radius-row: 0px;
  }
  .act.is-danger {
    color: var(--danger);
  }
  .mark {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    color: var(--muted);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .is-danger .mark {
    color: inherit;
  }
  .editor {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0 0 0 3.5rem;
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .clocks {
    padding-inline-end: calc(var(--row-height) + var(--space-1));
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .clocks > :global(*:not(.to, .long)) {
    flex: 1 1 6.5rem;
    min-width: 0;
  }
  .to {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .nowish {
    display: flex;
    align-items: center;
    color: var(--muted-strong);
  }
  .long {
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .shut {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .delete {
    width: auto;
    margin-inline-start: auto;
  }
</style>
