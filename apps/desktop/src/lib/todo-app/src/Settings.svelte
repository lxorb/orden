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
  let syncing = $state(false)
  $effect(() => closeOnBack(true, onclose))
  $effect(() => closeOnBack(nav.reminders, () => (nav.reminders = false)))
  function sync() {
    syncing = true
    void onrefresh()
      .catch(() => undefined)
      .then(() => (syncing = false))
  }
</script>

<PushStack shown={nav.reminders ? true : null} onback={() => (nav.reminders = false)} name="reminders">
  {#snippet under()}
    <div class="settings" data-todo-settings>
      <YouPage onback={onclose}>
        <h2 class="orden-section">Todos</h2>
        <div class="card">
          <span class="row" data-todo-reminders>
            <NextRow label="Reminders" value={remindWords(reminders.before)} onclick={() => (nav.reminders = true)} />
          </span>
          <WeekRow />
        </div>
        {#snippet after()}
          <button type="button" class="orden-row" disabled={syncing} data-todo-sync onclick={sync}
            >{syncing ? 'Syncing' : 'Sync now'}</button
          >
        {/snippet}
      </YouPage>
    </div>
  {/snippet}
  {#snippet over()}
    <RemindPage {reminders} onback={() => (nav.reminders = false)} />
  {/snippet}
</PushStack>

<style>
  .settings {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: contents;
  }
</style>
