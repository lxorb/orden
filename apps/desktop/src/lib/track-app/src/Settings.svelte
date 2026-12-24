<script lang="ts">
  import { quietly } from '../../platform/src/api'
  import { NextRow, SwitchRow, WeekRow, YouPage } from '../../phone-kit/src/api'

  type Kept = () => Promise<string | null>
  interface Keeping {
    exportCsv: Kept
    exportJson: Kept
    importJson: Kept
  }
  const {
    reminders,
    keeping,
    onrefresh,
    onactivities,
  }: {
    reminders: { readonly on: boolean; set(on: boolean): void }
    keeping: () => Promise<Keeping>
    onrefresh: () => Promise<void>
    onactivities: () => void
  } = $props()
  const DATA: readonly { id: string; label: string; run: (kept: Keeping) => Promise<string | null> }[] = [
    { id: 'csv', label: 'Export as CSV', run: (kept) => kept.exportCsv() },
    { id: 'json', label: 'Export as JSON', run: (kept) => kept.exportJson() },
    { id: 'import', label: 'Import', run: (kept) => kept.importJson() },
  ]
  let told = $state('')
  function keep(one: (typeof DATA)[number]) {
    told = ''
    void keeping()
      .then((kept) => one.run(kept))
      .then(
        (said) => (told = said ?? ''),
        (error: unknown) => {
          quietly(error)
          told = 'That did not work'
        },
      )
  }
</script>

<YouPage data-track-settings {onrefresh}>
  <h2 class="orden-section">Tracking</h2>
  <div class="card">
    <span class="activities" data-track-activities>
      <NextRow label="Activities and goals" onclick={onactivities} />
    </span>
    <WeekRow />
    <SwitchRow label="Reminders" on={reminders.on} data-track-reminders onchange={(on: boolean) => reminders.set(on)} />
  </div>
  <h2 class="orden-section">Data</h2>
  <div class="card" data-track-data>
    {#each DATA as one (one.id)}
      <button type="button" class="orden-row" data-track-keep={one.id} onclick={() => keep(one)}>{one.label}</button>
    {/each}
  </div>
  {#if told}<p class="told" role="status" data-track-told>{told}</p>{/if}
</YouPage>

<style>
  .activities {
    display: contents;
  }
  .told {
    margin: var(--space-2) var(--space-1) 0;
    color: var(--muted-strong);
    font-size: var(--text-base);
  }
</style>
