<script lang="ts">
  import { type DeviceSlot, deviceSlots, gapsIn } from './machine'
  import { MINUTE } from './days'
  import { clock, length } from './look'
  import type { Minute } from './minutes'

  const { from, to, minutes }: { from: number; to: number; minutes: readonly Minute[] } = $props()
  const LINES = [
    ['battery', 'Battery', (one: DeviceSlot) => one.battery?.now ?? null],
    ['cpu', 'CPU', (one: DeviceSlot) => one.cpu],
    ['memory', 'Memory', (one: DeviceSlot) => one.memory],
  ] as const
  const STATES = [
    ['screen', 'Screen off', (one: DeviceSlot) => one.screenOff],
    ['offline', 'Offline', (one: DeviceSlot) => one.offline],
  ] as const
  const LEGEND = [
    ['battery', 'Battery'],
    ['charging', 'Charging'],
    ['cpu', 'CPU'],
    ['memory', 'Memory'],
    ['asleep', 'Asleep'],
    ['off', 'Off'],
    ['screen', 'Screen off'],
    ['offline', 'Offline'],
  ] as const
  let width = $state(0)
  const whole = $derived(to - from)
  const size = $derived(Math.max(MINUTE, Math.round(whole / Math.max(60, Math.floor(width / 4)) / MINUTE) * MINUTE))
  const slots = $derived(deviceSlots(minutes, from, to, size))
  const across = (moment: number, of: number) => ((moment - from) / whole) * of
  const pathOf = (read: (one: DeviceSlot) => number | null) =>
    slots
      .flatMap((one, index) => {
        const value = read(one)
        const before = slots[index - 1]
        if (value === null) return []
        const pen = before && read(before) !== null ? 'L' : 'M'
        return [`${pen}${across(one.from + size / 2, 1000).toFixed(1)},${(30 - value * 28).toFixed(1)}`]
      })
      .join(' ')
  function runs(lasting: (one: DeviceSlot) => number) {
    const out: { from: number; to: number }[] = []
    for (const one of slots) {
      if (!lasting(one)) continue
      const last = out.at(-1)
      if (last?.to === one.from) last.to = one.from + size
      else out.push({ from: one.from, to: one.from + size })
    }
    return out
  }
  const said = (name: string, one: { from: number; to: number }) => `${name}, ${clock(one.from)}–${clock(one.to)}`
  const states = $derived([
    ...gapsIn(minutes, from, to).map((one) => ({
      ...one,
      title: `${said(one.kind === 'off' ? 'Off' : 'Asleep', one)}, ${length(one.to - one.from)}`,
    })),
    ...STATES.flatMap(([kind, name, lasting]) =>
      runs(lasting).map((one) => ({ ...one, kind, title: said(name, one) })),
    ),
  ])
  function lastOf(read: (one: DeviceSlot) => number | null) {
    const last = slots
      .map(read)
      .filter((one) => one !== null)
      .at(-1)
    return last === undefined ? 'no reading' : `${Math.round(last * 100)}%`
  }
</script>

{#snippet mark(kind: string, one: { from: number; to: number }, title?: string)}
  <span
    class="mark {kind}"
    style:left="{across(one.from, 100)}%"
    style:width="{((one.to - one.from) / whole) * 100}%"
    {title}
  ></span>
{/snippet}

<div class="device" dir="ltr" data-time-device>
  <div class="labels" aria-hidden="true">
    {#each LINES as [key, label] (key)}<span class="line-label">{label}</span>{/each}
    <span class="strip-label">State</span>
  </div>
  <div class="track" bind:clientWidth={width}>
    {#each LINES as [key, label, read] (key)}
      <div class="lane" data-device={key} title="{label}, last {lastOf(read)}">
        {#if key === 'battery'}
          {#each runs((one) => one.charging) as run (run.from)}{@render mark('charging', run)}{/each}
        {/if}
        <svg viewBox="0 0 1000 32" preserveAspectRatio="none" aria-hidden="true">
          <path class={key} d={pathOf(read)} />
        </svg>
      </div>
    {/each}
    <div class="lane strip" data-device="state">
      {#each states as one (`${one.kind}-${one.from}`)}{@render mark(one.kind, one, one.title)}{/each}
    </div>
    <div class="legend" aria-hidden="true">
      {#each LEGEND as [kind, label] (kind)}<span><i class="key {kind}"></i>{label}</span>{/each}
    </div>
  </div>
</div>

<style>
  .device {
    --line: 32px;
    --strip: 14px;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: var(--space-3);
    margin-top: var(--space-3);
    padding-top: var(--space-3);
  }
  .labels {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 4.5rem;
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .labels span {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    white-space: nowrap;
  }
  .line-label {
    height: var(--line);
  }
  .strip-label {
    height: var(--strip);
  }
  .track {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .lane {
    position: relative;
    height: var(--line);
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .lane.strip {
    height: var(--strip);
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  path {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .battery {
    --ink: var(--success);
  }
  .cpu {
    --ink: var(--accent);
  }
  .memory {
    --ink: var(--muted-strong);
  }
  .mark {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  .key {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: var(--ink);
  }
  .charging {
    background: color-mix(in srgb, var(--success) 16%, transparent);
  }
  .asleep {
    background: repeating-linear-gradient(135deg, var(--muted) 0 2px, transparent 2px 5px);
  }
  .off {
    background: var(--muted-strong);
  }
  .screen {
    background: color-mix(in srgb, var(--muted) 45%, transparent);
  }
  .offline {
    background: color-mix(in srgb, var(--danger) 45%, transparent);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    margin-top: var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .key.charging {
    background: color-mix(in srgb, var(--success) 30%, transparent);
  }
</style>
