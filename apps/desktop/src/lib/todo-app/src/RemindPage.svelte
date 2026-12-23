<script lang="ts">
  import { method, whenBack } from '../../platform/src/api'
  import { PhonePage, PickRow } from '../../phone-kit/src/api'
  import { REMIND_BEFORE, remindWords } from './phone'
  import type { Reminders } from './remind.svelte'

  const { reminders, onback }: { reminders: Reminders; onback: () => void } = $props()
  const exact = method('exactAlarms')
  let late = $state(exact ? !exact() : false)
  $effect(() => (exact ? whenBack(() => (late = !exact())) : undefined))
</script>

<PhonePage data-todo-reminders-page title="Reminders" {onback} name="reminders">
  <div class="card" role="radiogroup" aria-label="Reminders">
    {#each REMIND_BEFORE as one (one)}
      <PickRow
        label={remindWords(one)}
        on={reminders.before === one}
        data-todo-remind-at={one}
        onclick={() => reminders.set(one)}
      />
    {/each}
  </div>
  <p class="hint">
    On the day a todo is due, or the day it starts when nothing is due. A time on the todo takes the place of 9:00. Kept
    with your account.
  </p>
  {#if reminders.on && late}
    <div class="card">
      <button type="button" class="orden-row" data-todo-exact onclick={() => method('askExactAlarms')?.()}
        >Let reminders ring on time</button
      >
    </div>
  {/if}
</PhonePage>

<style>
  .hint {
    margin: var(--space-2) var(--space-1) var(--space-5);
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
