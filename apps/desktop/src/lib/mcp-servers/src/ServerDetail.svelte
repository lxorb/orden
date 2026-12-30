<script lang="ts">
  import { DetailHead, Select, Setting, Switch } from '../../ui-controls/src/api'
  import { commandLine, type Permission, PERMISSIONS, type ServerView, stateWords } from './mcp'
  import { mcp } from './servers.svelte'
  import SignIn from './SignIn.svelte'

  const { view, onback, onedit }: { view: ServerView; onback: () => void; onedit: () => void } = $props()
  let restarting = $state(false)
  async function restart() {
    restarting = true
    await mcp.restart(view.id)
    restarting = false
  }
  async function remove() {
    if (await mcp.remove(view)) onback()
  }
</script>

{#snippet state()}
  {stateWords(view)}
  <small class="detail">{commandLine(view.transport)}</small>
{/snippet}

<DetailHead {onback} title={view.name} />

<div class="orden-box">
  <Setting label={state} onpress={() => void mcp.switch(view.id, !view.on)}>
    <SignIn {view} />
    <Switch on={view.on} label={`Use ${view.name}`} onchange={(on: boolean) => void mcp.switch(view.id, on)} />
  </Setting>
  {#if view.state === 'failed' && view.error}
    <p class="orden-setting error bad" role="alert">{view.error}</p>
  {/if}
</div>

{#if view.listed.length}
  <h3>Tools</h3>
  <div class="orden-box">
    {#each view.listed as tool (tool.name)}
      <Setting label={tool.title ?? tool.name} note={tool.description}>
        <Select
          plain
          label={`Permission for ${tool.name}`}
          value={tool.permission}
          options={PERMISSIONS}
          onchange={(value: string) => void mcp.permission(view.id, tool.name, value as Permission)}
        />
      </Setting>
    {/each}
  </div>
{:else if view.state === 'ready'}
  <p class="hint">This server offers no tools.</p>
{/if}

<div class="orden-box">
  <button class="orden-action" disabled={restarting || !view.on} onclick={() => void restart()}>Restart</button>
  <button class="orden-action" onclick={onedit}>Edit</button>
  <button class="orden-action is-danger" onclick={() => void remove()}>Remove</button>
</div>

<style>
  .detail {
    font-family: var(--font-mono);
  }
  .error {
    margin: 0;
    font-size: var(--text-sm);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
