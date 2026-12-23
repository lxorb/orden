<script lang="ts">
  import Screen from './Screen.svelte'
  import { setup } from './setup-state.svelte'

  let imported = $state(0)
</script>

<Screen
  title="Bring your MCP servers"
  primary={{ label: 'Continue', disabled: imported === 0, onclick: () => setup.next('mcp') }}
  quiet={imported === 0 ? { label: 'Skip', onclick: () => setup.next('mcp') } : null}
>
  <p class="lead rise">Orden's AI can use the tools of the servers your other apps already reach.</p>
  {#if setup.mcp}
    <div class="o-pane rise">
      <setup.mcp.Picker found={setup.mcp.found} onimported={(count) => (imported += count)} />
    </div>
  {/if}
</Screen>

<style>
  .lead {
    margin: 0;
    color: var(--muted);
    font-size: 16px;
    line-height: 1.45;
    text-align: center;
    text-wrap: balance;
  }
</style>
