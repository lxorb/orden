<script lang="ts">
  import SettingsExport from './SettingsExport.svelte'
  import SettingsGeneral from './SettingsGeneral.svelte'
  import SettingsImport from './SettingsImport.svelte'
  import SettingsSecurity from './SettingsSecurity.svelte'
  import { SETTINGS_TABS, type PassUi } from '../../pass-sync/src/api'

  const { ui }: { ui: PassUi } = $props()
  const TABS = {
    general: 'General',
    security: 'Security',
    import: 'Import',
    export: 'Export',
  } as const
  const tab = $derived(ui.view.settingsTab)
</script>

<section class="settings" aria-label="Settings">
  <header class="head orden-tab-head">
    <h2 class="orden-title">Settings</h2>
    <div class="orden-segmented tabs" role="tablist" aria-label="Settings">
      {#each SETTINGS_TABS as one (one)}
        <button
          class="orden-press"
          type="button"
          role="tab"
          aria-selected={tab === one}
          class:on={tab === one}
          onclick={() => ui.show({ settingsTab: one })}
        >
          {TABS[one]}
        </button>
      {/each}
    </div>
  </header>

  <div class="body orden-boxes" data-scrolls>
    {#if tab === 'general'}
      <SettingsGeneral />
    {:else if tab === 'security'}
      <SettingsSecurity />
    {:else if tab === 'import'}
      <SettingsImport onopen={() => void ui.choose({ kind: 'all' })} />
    {:else}
      <SettingsExport />
    {/if}
  </div>
</section>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    height: 100%;
    max-width: 43rem;
  }
  .head {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    --head-start: var(--space-5);
    --head-end: var(--space-5);
    padding-block: var(--space-4) var(--space-3);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--space-5) var(--space-6);
  }
</style>
