<script lang="ts">
  import { NEXT_MARK, PhonePage } from '../../../phone-kit/src/api'
  import { accentIdFor } from '../../../theme/src/api'
  import { longPress, prompt, Reorder, viewport } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { length } from '../look'
  import type { Activity } from '../records'
  import { time } from '../time.svelte'
  import { activityMenu } from './activity-menu'

  const { onback, onopen }: { onback: () => void; onopen: (activity: string) => void } = $props()
  const ADD_MARK = 'M6.5 2v9M2 6.5h9'
  const live = $derived(time.activities.filter((one) => !one.archived))
  const archived = $derived(time.activities.filter((one) => one.archived))
  const reorder = new Reorder((id, to) => time.moveActivity(id, to))
  function goalsOf(activity: Activity): string {
    const day = time.goalFor(activity.id, 'day')
    const week = time.goalFor(activity.id, 'week')
    return [day ? `${length(day.ms)} a day` : '', week ? `${length(week.ms)} a week` : ''].filter(Boolean).join(', ')
  }
  async function add() {
    const said = await prompt.ask({ title: 'New activity', placeholder: 'Name', confirmLabel: 'Add' })
    const name = said?.trim()
    if (!name) return
    const same = time.activities.find((one) => one.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    if (same?.archived) time.changeActivity(same.id, { archived: false })
    else if (!same) time.addActivity(name, accentIdFor(name))
  }
  function more(event: MouseEvent, id: string) {
    const one = time.activity(id)
    if (one) activityMenu(event, one, () => onopen(one.id))
  }
  function held(node: HTMLElement, id: string) {
    const made = longPress(node, (event) => more(event, id))
    return { destroy: () => made.destroy() }
  }
</script>

{#snippet row(activity: Activity)}
  <button
    type="button"
    class="orden-row entry"
    data-activity={activity.id}
    data-activity-open
    use:held={activity.id}
    use:reorder.row={activity.archived ? null : activity.id}
    oncontextmenu={(event) => (viewport.touch ? event.preventDefault() : more(event, activity.id))}
    onclick={() => onopen(activity.id)}
  >
    <span class="tile" class:gone={activity.archived}><ActivityMark activity={activity.id} size={20} /></span>
    <span class="words">
      <span class="name" dir="auto">{activity.name}</span>
      {#if goalsOf(activity)}<span class="goals">{goalsOf(activity)}</span>{/if}
    </span>
    <svg class="next" viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
  </button>
{/snippet}

<div class="activities" data-track-activities-page>
  <PhonePage title="Activities and goals" {onback} name="activities">
    {#snippet actions()}
      <button type="button" class="orden-glyph" aria-label="New activity" data-activity-add onclick={() => void add()}>
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={ADD_MARK} /></svg>
      </button>
    {/snippet}
    {#if live.length}
      <div class="card" data-time-sheet use:reorder.list>
        {#each live as activity (activity.id)}
          {@render row(activity)}
        {/each}
      </div>
      <p class="hint">
        Touch an activity to change its name, colour and goals. Hold it for a menu, or hold and drag it to change the
        order.
      </p>
    {:else}
      <div class="empty">
        <p>No activities yet. An activity is what your time goes to, like Reading or Work.</p>
        <button type="button" class="orden-button" onclick={() => void add()}>New activity</button>
      </div>
    {/if}
    {#if archived.length}
      <h2 class="orden-section">Archived</h2>
      <div class="card" data-activity-archived>
        {#each archived as activity (activity.id)}
          {@render row(activity)}
        {/each}
      </div>
    {/if}
  </PhonePage>
</div>

<style>
  .activities {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .entry {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }
  .tile {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    margin-inline-start: calc(-1 * var(--space-1));
  }
  .tile.gone {
    filter: grayscale(1);
    opacity: 0.6;
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    text-align: start;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .goals {
    color: var(--muted);
    font-size: var(--text-sm);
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
  .hint {
    margin: var(--space-2) var(--space-1) 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-6) var(--space-4);
    color: var(--muted-strong);
    text-align: center;
  }
  .empty p {
    margin: 0;
  }
</style>
