<script lang="ts">
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
  import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
  import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { iconChoosing } from '@orden/contracts'
  import { NEXT_MARK, PhonePage } from '../../../phone-kit/src/api'
  import { accentColour, ACCENTS, theme } from '../../../theme/src/api'
  import { Swatches } from '../../../ui-controls/src/api'
  import { menu } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { time } from '../time.svelte'
  import { archive, GOALS, goalWords, remove } from './activity-menu'
  import { asks } from './asking.svelte'

  const { activity, onback }: { activity: string; onback: () => void } = $props()
  const shown = $derived(time.activity(activity))
  const live = $derived(time.activities.filter((one) => !one.archived))
  const at = $derived(live.findIndex((one) => one.id === activity))
  const swatches = $derived(
    ACCENTS.map((one) => ({ value: one.id, label: one.name, colour: accentColour(one.id, theme.current) })),
  )
  function renamed(field: HTMLInputElement) {
    if (shown && field.value.trim()) time.changeActivity(shown.id, { name: field.value })
    else field.value = shown?.name ?? ''
  }
  function more(from: HTMLElement) {
    const one = shown
    if (!one) return
    const box = from.getBoundingClientRect()
    menu.show(
      new MouseEvent('contextmenu', { clientX: box.right, clientY: box.bottom }),
      [
        ...(at > 0 ? [{ label: 'Move up', icon: ArrowUp, run: () => time.moveActivity(one.id, at - 1) }] : []),
        ...(at >= 0 && at < live.length - 1
          ? [{ label: 'Move down', icon: ArrowDown, run: () => time.moveActivity(one.id, at + 1) }]
          : []),
        {
          label: one.archived ? 'Unarchive' : 'Archive',
          icon: one.archived ? ArchiveRestore : Archive,
          run: () => archive(one),
        },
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

<div class="activity" data-track-activity-page>
  <PhonePage title={shown?.name ?? 'Activity'} {onback} onmore={more} name="activity">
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
            onchange={(event) => renamed(event.currentTarget)}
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
</div>

<style>
  .activity {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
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
