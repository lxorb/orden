<script lang="ts">
  import { accentColour, ACCENTS, theme } from '../../../theme/src/api'
  import { BottomSheet, Swatches, Wheel } from '../../../ui-controls/src/api'
  import { HOUR, MINUTE } from '../days'
  import { time } from '../time.svelte'
  import { asks } from './asking.svelte'

  const STEP = 5
  const colouring = $derived(time.activity(asks.colour))
  const aiming = $derived(asks.goal === null ? null : time.activity(asks.goal.activity))
  const most = $derived(asks.goal?.per === 'week' ? 80 : 24)
  const hours = $derived(Array.from({ length: most + 1 }, (_, at) => `${String(at)} h`))
  const minutes = Array.from({ length: 60 / STEP }, (_, at) => `${String(at * STEP).padStart(2, '0')} min`)
  let hour = $state(1)
  let minute = $state(0)
  $effect.pre(() => {
    const goal = asks.goal
    if (!goal) return
    const ms = time.goalFor(goal.activity, goal.per)?.ms ?? HOUR
    hour = Math.min(Math.floor(ms / HOUR), goal.per === 'week' ? 80 : 24)
    minute = Math.round((ms % HOUR) / MINUTE / STEP) % (60 / STEP)
  })
  const swatches = $derived(
    ACCENTS.map((one) => ({ value: one.id, label: one.name, colour: accentColour(one.id, theme.current) })),
  )
  function aimed(ms: number | null) {
    const goal = asks.goal
    asks.goal = null
    if (goal) time.setGoal(goal.activity, goal.per, ms)
  }
</script>

<BottomSheet open={colouring !== null} label="Colour" onclose={() => (asks.colour = null)} lands>
  {#if colouring}
    <div class="ask" data-track-colour>
      <h2 class="title">Colour</h2>
      <p class="what">{colouring.name}</p>
      <Swatches
        options={swatches}
        label="Colour"
        chosen={colouring.tint ?? ''}
        onchoose={(tint: string) => {
          time.changeActivity(colouring.id, { tint })
          asks.colour = null
        }}
      />
    </div>
  {/if}
</BottomSheet>
<BottomSheet open={aiming !== null} label="Goal" onclose={() => (asks.goal = null)} lands>
  {#if aiming && asks.goal}
    {@const had = time.goalFor(aiming.id, asks.goal.per) !== null}
    <div class="ask" data-track-goal={asks.goal.per}>
      <h2 class="title">{asks.goal.per === 'day' ? 'Daily goal' : 'Weekly goal'}</h2>
      <p class="what">{aiming.name}</p>
      <div class="wheels">
        <Wheel label="Hours" words={hours} at={hour} onpick={(at: number) => (hour = at)} />
        <Wheel label="Minutes" words={minutes} at={minute} onpick={(at: number) => (minute = at)} />
      </div>
      <div class="acts">
        {#if had}
          <button type="button" class="orden-button is-quiet" data-track-goal-none onclick={() => aimed(null)}
            >No goal</button
          >
        {/if}
        <button
          type="button"
          class="orden-button"
          data-track-goal-save
          disabled={hour === 0 && minute === 0}
          onclick={() => aimed(hour * HOUR + minute * STEP * MINUTE)}>Save</button
        >
      </div>
    </div>
  {/if}
</BottomSheet>

<style>
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .title {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .what {
    margin: calc(-1 * var(--space-2)) 0 0;
    color: var(--muted);
    font-size: var(--text-base);
  }
  .wheels {
    display: flex;
    gap: var(--space-2);
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .acts button {
    min-width: calc(var(--touch-target) * 2);
    min-height: var(--touch-target);
  }
</style>
