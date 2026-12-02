<script lang="ts">
  import { method } from '../../platform/src/api'
  import { YouPage } from '../../phone-kit/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'
  import { REMIND_AT } from './phone'
  import type { Reminders } from './phone.svelte'

  const {
    reminders,
    onrefresh,
    onclose,
  }: { reminders: Reminders; onrefresh: () => Promise<unknown>; onclose: () => void } = $props()
  const exact = method('exactAlarms')
  let late = $state(exact ? !exact() : false)
  let syncing = $state(false)
  $effect(() => closeOnBack(true, onclose))
  $effect(() => {
    if (!exact) return
    const seen = () => {
      if (document.visibilityState === 'visible') late = !exact()
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  })
  function sync() {
    syncing = true
    void onrefresh()
      .catch(() => undefined)
      .then(() => (syncing = false))
  }
</script>

<div class="settings" data-todo-settings>
  <YouPage onback={onclose}>
    <h2 class="orden-section">Todos</h2>
    <div class="card">
      <button
        type="button"
        role="switch"
        class="orden-row line"
        aria-checked={reminders.on}
        data-todo-reminders
        onclick={() => reminders.set(!reminders.on)}
      >
        <span class="words">
          <span>Reminders</span>
          <span class="orden-row-meta">At {REMIND_AT}:00 on the day a todo is due or starts</span>
        </span>
        <span class="orden-switch" class:on={reminders.on} aria-hidden="true"></span>
      </button>
      {#if reminders.on && late}
        <button type="button" class="orden-row" data-todo-exact onclick={() => method('askExactAlarms')?.()}>
          Let reminders ring on time
        </button>
      {/if}
    </div>
    {#snippet after()}
      <button type="button" class="orden-row" disabled={syncing} data-todo-sync onclick={sync}>
        {syncing ? 'Syncing' : 'Sync now'}
      </button>
    {/snippet}
  </YouPage>
</div>

<style>
  .settings {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .line {
    justify-content: space-between;
    height: auto;
    padding-block: var(--space-2);
    text-align: start;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
</style>
