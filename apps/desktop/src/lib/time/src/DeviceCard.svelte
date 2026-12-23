<script lang="ts">
  import { deviceSum } from './machine'
  import { length } from './look'
  import type { Minute } from './minutes'

  const { from, to, minutes }: { from: number; to: number; minutes: readonly Minute[] } = $props()
  const sum = $derived(deviceSum(minutes, from, to))
  const percent = (value: number) => `${Math.round(value * 100)}%`
  const lasting = (ms: number) => (ms ? length(ms) : null)
  const { battery, cpu, memory } = $derived(sum)
  const rows = $derived(
    [
      ['Battery', battery && percent(battery.now)],
      ['On battery', lasting(sum.onBattery)],
      ['Charging', lasting(sum.charging)],
      ['CPU', cpu === null ? null : percent(cpu)],
      ['Memory', memory === null ? null : percent(memory)],
      ['Asleep', lasting(sum.asleep)],
      ['Off', lasting(sum.off)],
      ['Screen off', lasting(sum.screenOff)],
      ['Offline', lasting(sum.offline)],
    ].filter(([, value]) => value !== null),
  )
  const spread = $derived(
    battery && battery.low < battery.high ? `${percent(battery.low)} to ${percent(battery.high)}` : '',
  )
</script>

{#if rows.length}
  <section class="card device" data-time-device-card>
    <p class="orden-section">This device</p>
    <ul>
      {#each rows as [name, value] (name)}
        <li class="orden-row is-short" data-device-row={name}>
          <span class="orden-row-label">{name}</span>
          {#if name === 'Battery' && spread}<span class="orden-row-meta more">{spread}</span>{/if}
          <span class="orden-row-meta value">{value}</span>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .card {
    min-width: 0;
    padding: var(--space-4) var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .orden-section {
    margin: 0 0 var(--space-1);
    padding: 0 var(--row-pad);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .orden-row-meta {
    font-variant-numeric: tabular-nums;
  }
  .value {
    flex: 0 0 4.25rem;
    text-align: end;
  }
  .more {
    color: var(--muted);
  }
</style>
