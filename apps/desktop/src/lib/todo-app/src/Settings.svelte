<script lang="ts">
  import { NextRow, PushStack, WeekRow, YouPage } from '../../phone-kit/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'
  import type { TodoNav } from './nav.svelte'
  import { remindWords } from './phone'
  import type { Reminders } from './remind.svelte'
  import RemindPage from './RemindPage.svelte'

  const {
    nav,
    reminders,
    onrefresh,
    onclose,
  }: { nav: TodoNav; reminders: Reminders; onrefresh: () => Promise<unknown>; onclose: () => void } = $props()
  $effect(() => closeOnBack(true, onclose))
  $effect(() => closeOnBack(nav.reminders, () => (nav.reminders = false)))
</script>

<PushStack shown={nav.reminders ? true : null} onback={() => (nav.reminders = false)} name="reminders">
  {#snippet under()}
    <YouPage data-todo-settings {onrefresh} onback={onclose}>
      <h2 class="orden-section">Todos</h2>
      <div class="card">
        <span class="row" data-todo-reminders>
          <NextRow label="Reminders" value={remindWords(reminders.before)} onclick={() => (nav.reminders = true)} />
        </span>
        <WeekRow />
      </div>
    </YouPage>
  {/snippet}
  {#snippet over()}
    <RemindPage {reminders} onback={() => (nav.reminders = false)} />
  {/snippet}
</PushStack>

<style>
  .row {
    display: contents;
  }
</style>
