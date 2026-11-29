<script lang="ts">
  import { NextRow, YouPage } from '../../phone-kit/src/api'
  import { closeOnBack } from '../../ui-kit/src/api'

  const {
    reminders,
    onrefresh,
    onactivities,
    onclose,
  }: {
    reminders: { readonly on: boolean; set(on: boolean): void }
    onrefresh: () => Promise<void>
    onactivities: () => void
    onclose: () => void
  } = $props()
  let syncing = $state(false)
  $effect(() => closeOnBack(true, onclose))
  function sync() {
    syncing = true
    void onrefresh()
      .catch(() => undefined)
      .then(() => (syncing = false))
  }
</script>

<div class="settings" data-track-settings>
  <YouPage onback={onclose}>
    <h2 class="orden-section">Tracking</h2>
    <div class="card">
      <span class="activities" data-track-activities>
        <NextRow label="Activities and goals" onclick={onactivities} />
      </span>
      <button
        type="button"
        role="switch"
        class="orden-row line"
        aria-checked={reminders.on}
        data-track-reminders
        onclick={() => reminders.set(!reminders.on)}
      >
        <span>Reminders</span>
        <span class="orden-switch" class:on={reminders.on} aria-hidden="true"></span>
      </button>
    </div>
    {#snippet after()}
      <button type="button" class="orden-row" disabled={syncing} data-track-sync onclick={sync}
        >{syncing ? 'Syncing' : 'Sync now'}</button
      >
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
  .activities {
    display: contents;
  }
  .line {
    justify-content: space-between;
  }
</style>
