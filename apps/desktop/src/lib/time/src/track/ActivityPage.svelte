<script lang="ts">
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { iconChoosing } from '@orden/contracts'
  import { NEXT_MARK, PhonePage } from '../../../phone-kit/src/api'
  import { Swatches } from '../../../ui-controls/src/api'
  import { menu } from '../../../ui-kit/src/api'
  import { archiving, GOALS, moves, named } from '../activity-acts'
  import ActivityMark from '../ActivityMark.svelte'
  import { tintSwatches } from '../look'
  import { time } from '../time.svelte'
  import { goalWords, remove } from './activity-menu'
  import { asks } from './asking.svelte'

  const { activity, onback }: { activity: string; onback: () => void } = $props()
  const shown = $derived(time.activity(activity))
  const swatches = $derived(tintSwatches())
  function more(from: HTMLElement) {
    const one = shown
    if (!one) return
    const box = from.getBoundingClientRect()
    menu.show(
      new MouseEvent('contextmenu', { clientX: box.right, clientY: box.bottom }),
      [
        ...moves(one),
        archiving(one),
        {
          label: 'Delete',
          icon: Trash2,
          danger: true,
          run: () => void remove(one).then((gone) => gone && onback()),
        },
      ],
      { title: one.name, opener: from },
    )
  }
</script>

<PhonePage data-track-activity-page title={shown?.name ?? 'Activity'} {onback} onmore={more} name="activity">
  {#if shown}
    <div class="card">
      <label class="orden-row line">
        <span class="key">Name</span>
        <input
          class="naming"
          aria-label="Name"
          value={shown.name}
          enterkeyhint="done"
          data-activity-name
          onchange={(event) => named(shown, event.currentTarget)}
          onkeydown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
      </label>
      {#if iconChoosing()}
        <button
          type="button"
          class="orden-row line"
          data-activity-icon
          onclick={() => iconChoosing()?.pass(shown.icon, (icon) => time.changeActivity(shown.id, { icon }))}
        >
          <span class="key">Icon</span>
          <ActivityMark activity={shown.id} size={20} />
        </button>
      {/if}
    </div>
    <h2 class="orden-section">Colour</h2>
    <div class="card swatches" data-activity-colours>
      <Swatches
        options={swatches}
        label="Colour"
        chosen={shown.tint ?? ''}
        own
        onchoose={(tint: string) => time.changeActivity(shown.id, { tint })}
      />
    </div>
    <h2 class="orden-section">Goals</h2>
    <div class="card">
      {#each GOALS as goal (goal.per)}
        <button
          type="button"
          class="orden-row line"
          data-activity-goal={goal.per}
          onclick={() => (asks.goal = { activity: shown.id, per: goal.per })}
        >
          <span class="key">{goal.label}</span>
          <span class="orden-row-meta">{goalWords(shown.id, goal.per) || 'None'}</span>
          <svg class="next" viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
        </button>
      {/each}
    </div>
    {#if shown.archived}
      <p class="hint">Archived: it is kept with its time, and left off the timer.</p>
    {/if}
  {/if}
</PhonePage>

<style>
  .line {
    gap: var(--space-3);
  }
  .key {
    flex: 1;
    min-width: 0;
  }
  .naming {
    flex: 2;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0;
    border: none;
    background: none;
    color: var(--text-strong);
    font: inherit;
    text-align: end;
  }
  .naming:focus {
    text-align: start;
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
  .swatches {
    padding: var(--space-3) var(--touch-pad);
  }
  .hint {
    margin: var(--space-3) var(--space-1) 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
