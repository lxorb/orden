<script lang="ts">
  import { NextRow, YouPage } from '../../phone-kit/src/api'

  type Kept = () => Promise<string | null>
  interface Keeping {
    exportCsv: Kept
    exportJson: Kept
    importJson: Kept
    importWatch: Kept
  }
  const {
    reminders,
    keeping,
    onrefresh,
    onactivities,
    onback,
  }: {
    reminders: { readonly on: boolean; set(on: boolean): void }
    keeping: () => Promise<Keeping>
    onrefresh: () => Promise<void>
    onactivities: () => void
    onback: () => void
  } = $props()
  const DATA: readonly { id: string; label: string; run: (kept: Keeping) => Promise<string | null> }[] = [
    { id: 'csv', label: 'Export as CSV', run: (kept) => kept.exportCsv() },
    { id: 'json', label: 'Export as JSON', run: (kept) => kept.exportJson() },
    { id: 'import', label: 'Import', run: (kept) => kept.importJson() },
    { id: 'watch', label: 'Import watch data (FIT)', run: (kept) => kept.importWatch() },
  ]
  let told = $state('')
  function keep(one: (typeof DATA)[number]) {
    told = ''
    void keeping()
      .then((kept) => one.run(kept))
      .then(
        (said) => (told = said ?? ''),
        () => (told = 'That did not work'),
      )
  }
  let syncing = $state(false)
  function sync() {
    syncing = true
    void onrefresh()
      .catch(() => undefined)
      .then(() => (syncing = false))
  }
</script>

<div class="settings" data-track-settings>
  <YouPage {onback}>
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
    <h2 class="orden-section">Data</h2>
    <div class="card" data-track-data>
      {#each DATA as one (one.id)}
        <button type="button" class="orden-row" data-track-keep={one.id} onclick={() => keep(one)}>{one.label}</button>
      {/each}
    </div>
    {#if told}<p class="told" role="status" data-track-told>{told}</p>{/if}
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
  .told {
    margin: var(--space-2) var(--space-1) 0;
    color: var(--muted-strong);
    font-size: var(--text-base);
  }
</style>
