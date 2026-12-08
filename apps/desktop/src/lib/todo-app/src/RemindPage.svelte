<script lang="ts">
  import { method } from '../../platform/src/api'
  import { PhonePage } from '../../phone-kit/src/api'
  import { REMIND_BEFORE, remindWords } from './phone'
  import type { Reminders } from './remind.svelte'

  const { reminders, onback }: { reminders: Reminders; onback: () => void } = $props()
  const TICK = 'M2.8 6.8 5.3 9.3l4.9-5.6'
  const exact = method('exactAlarms')
  let late = $state(exact ? !exact() : false)
  $effect(() => {
    if (!exact) return
    const seen = () => {
      if (document.visibilityState === 'visible') late = !exact()
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  })
</script>

<div class="reminders" data-todo-reminders-page>
  <PhonePage title="Reminders" {onback} name="reminders">
    <div class="card" role="radiogroup" aria-label="Reminders">
      {#each REMIND_BEFORE as one (one)}
        {@const on = reminders.before === one}
        <button
          type="button"
          role="radio"
          class="orden-row pick"
          aria-checked={on}
          data-todo-remind-at={one}
          onclick={() => reminders.set(one)}
        >
          <span>{remindWords(one)}</span>
          {#if on}<svg viewBox="0 0 13 13" aria-hidden="true"><path d={TICK} /></svg>{/if}
        </button>
      {/each}
    </div>
    <p class="hint">
      On the day a todo is due, or the day it starts when nothing is due. A time on the todo takes the place of 9:00.
      Kept with your account.
    </p>
    {#if reminders.on && late}
      <div class="card">
        <button type="button" class="orden-row" data-todo-exact onclick={() => method('askExactAlarms')?.()}
          >Let reminders ring on time</button
        >
      </div>
    {/if}
  </PhonePage>
</div>

<style>
  .reminders {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .pick {
    justify-content: space-between;
  }
  .pick svg {
    flex: none;
    width: var(--touch-mark);
    height: var(--touch-mark);
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .hint {
    margin: var(--space-2) var(--space-1) var(--space-5);
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
