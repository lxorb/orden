<script lang="ts">
  import { settingsWindow } from '@orden/contracts'
</script>

<div class="orden-setting">
  <span class="name">
    <span class="what">Keys that are both</span>
    <small>Who gets a key that Orden and the terminal both use is chosen under Shortcuts, Conflicts.</small>
  </span>
  <button class="orden-action" onclick={() => settingsWindow().show('shortcuts')}>Open</button>
</div>

<style>
  .name {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .name small {
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
