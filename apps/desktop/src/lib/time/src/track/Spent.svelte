<script lang="ts">
  import { PhonePage } from '../../../phone-kit/src/api'
  import { localDate } from '../../../platform/src/api'
  import Blocks from '../Blocks.svelte'
  import { daysAfter } from '../days'
  import { length, nameOf } from '../look'
  import { rangeTotals } from '../schedule'
  import { time } from '../time.svelte'

  const {
    drill,
    now,
    onback,
    onedit,
    onmanage,
  }: {
    drill: { activity: string; from: number; to: number }
    now: number
    onback: () => void
    onedit: () => void
    onmanage: () => void
  } = $props()
  const EDIT_MARK = 'M8.6 2.4l2 2-6.4 6.4-2.6.6.6-2.6z'
  const spent = $derived(
    rangeTotals(time.spans, [], drill.from, drill.to, now, { untracked: false }).slices.find(
      (one) => one.activity === drill.activity,
    )?.ms ?? 0,
  )
  const last = $derived(daysAfter(drill.to, -1))
  const span = $derived(
    last <= drill.from
      ? localDate(drill.from, { weekday: 'long', day: 'numeric', month: 'long' })
      : `${localDate(drill.from, { day: 'numeric', month: 'short' })} to ${localDate(last, { day: 'numeric', month: 'short' })}`,
  )
</script>

<div class="spent" data-track-spent={drill.activity}>
  <PhonePage title={nameOf(drill.activity, 'Not set')} {onback} name="spent">
    {#snippet actions()}
      <button type="button" class="orden-glyph" aria-label="Edit activity" data-track-spent-edit onclick={onedit}>
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={EDIT_MARK} /></svg>
      </button>
    {/snippet}
    <p class="sum"><strong>{length(spent)}</strong><span>{span}</span></p>
    <Blocks
      from={drill.from}
      to={drill.to}
      {now}
      minutes={[]}
      untracked={false}
      phone
      only={drill.activity}
      {onmanage}
    />
  </PhonePage>
</div>

<style>
  .spent {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .sum {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    margin: var(--space-2) 0;
    color: var(--muted);
    font-size: var(--text-base);
  }
  .sum strong {
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
  }
</style>
