<script lang="ts">
  import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs'
  import { EmptyState, PhonePage } from '../../../phone-kit/src/api'
  import { menu, segmented } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import type { Place } from '../counted'
  import { within } from '../lanes'
  import { length, placeTint, tintOf } from '../look'
  import { appName } from '../places'
  import type { Lane } from '../records'
  import { time } from '../time.svelte'
  import { watchedMinutes } from '../watched.svelte'

  const { span, now, onback }: { span: { from: number; to: number }; now: number; onback: () => void } = $props()
  const LANES: readonly [Lane, string][] = [
    ['space', 'Spaces'],
    ['site', 'Websites'],
    ['tab', 'Tabs'],
    ['app', 'Apps'],
  ]
  const minutes = watchedMinutes(() => [span.from, span.to])
  const found = $derived(within(time.spans, minutes.list, span.from, span.to, now))
  const groups = $derived(
    LANES.map(([lane, label]) => ({ lane, label, list: found.places[lane] })).filter((one) => one.list.length),
  )
  let picked = $state<Lane | null>(null)
  const group = $derived(groups.find((one) => one.lane === picked) ?? groups[0])
  const most = $derived(group?.list[0]?.ms ?? 1)
  function countAs(event: MouseEvent, lane: Lane, place: Place) {
    const was = time.ruleFor(lane, place.key)?.activity ?? null
    menu.show(
      event,
      [
        ...time.activities
          .filter((one) => !one.archived || one.id === was)
          .map((one) => ({
            label: one.name,
            dot: tintOf(one.id),
            checked: one.id === was,
            run: () => time.countAs(lane, place.key, one.id),
          })),
        null,
        {
          label: 'No activity',
          icon: CircleOff,
          checked: was === null,
          run: () => time.countAs(lane, place.key, null),
        },
      ],
      { title: `Count as: ${place.name}` },
    )
  }
</script>

<div class="places" data-track-places-page>
  <PhonePage title="Where time went" {onback} name="places">
    {#if group}
      {#if groups.length > 1}
        <div class="orden-segmented lanes" role="radiogroup" aria-label="Places" use:segmented>
          {#each groups as one (one.lane)}
            <button
              type="button"
              role="radio"
              aria-checked={group.lane === one.lane}
              class:on={group.lane === one.lane}
              data-track-lane={one.lane}
              onclick={() => (picked = one.lane)}>{one.label}</button
            >
          {/each}
        </div>
      {:else}
        <h2 class="orden-section">{group.label}</h2>
      {/if}
      <ul class="card" aria-label={group.label}>
        {#each group.list as place (place.key)}
          {@const rule = time.ruleFor(group.lane, place.key)}
          {@const named = group.lane === 'app' ? appName(place.key, place.name) : place.name}
          <li>
            <button
              type="button"
              class="orden-row place"
              style:--tint={placeTint(place.key)}
              style:--part={place.ms / most}
              data-track-place={place.key}
              onclick={(event) => countAs(event, group.lane, place)}
            >
              <span class="mark" aria-hidden="true"></span>
              <span class="orden-row-label name" dir="auto">{named}</span>
              {#if rule}<ActivityMark activity={rule.activity} size={16} />{/if}
              <span class="spent">{length(place.ms)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <EmptyState mood="sleepy" words="Nothing here yet" hint="Orden on a computer fills this in." />
    {/if}
  </PhonePage>
</div>

<style>
  .places {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .lanes {
    width: 100%;
    margin-bottom: var(--space-4);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .place {
    --bar: color-mix(in srgb, var(--tint) 14%, transparent);
    width: 100%;
    gap: var(--space-3);
    background: linear-gradient(var(--bar), var(--bar)) no-repeat 0 0 / calc(100% * var(--part)) 100%;
  }
  .mark {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--tint);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .spent {
    flex: none;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
  }
  @media (forced-colors: active) {
    .place {
      background: none;
    }
  }
</style>
