<script lang="ts">
  import { NextRow, PushStack, WeekRow, YouPage } from '../../phone-kit/src/api'
  import type { TodoNav } from './nav.svelte'
  import { remindWords } from './phone'
  import type { Reminders } from './remind.svelte'
  import RemindPage from './RemindPage.svelte'

  const { nav, reminders, onrefresh }: { nav: TodoNav; reminders: Reminders; onrefresh: () => Promise<unknown> } =
    $props()
</script>

<PushStack shown={nav.reminders ? true : null} onback={() => (nav.reminders = false)} name="reminders">
  {#snippet under()}
    <YouPage data-todo-settings {onrefresh}>
      <h2 class="orden-section">Todos</h2>
      <div class="orden-card">
        <NextRow
          label="Reminders"
          value={remindWords(reminders.before)}
          data-todo-reminders
          onclick={() => (nav.reminders = true)}
        />
        <WeekRow />
      </div>
    </YouPage>
  {/snippet}
  {#snippet over()}
    <RemindPage {reminders} />
  {/snippet}
</PushStack>
