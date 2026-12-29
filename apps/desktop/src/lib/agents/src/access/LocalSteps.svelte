<script lang="ts">
  import { Copyable, CopyButton, Fold } from '../../../ui-controls/src/api'
  import { mcpLine } from '../mcp'
  import type { AgentsPane } from '../settings/pane.svelte'
  import type { LocalChoice } from './choices'

  const { pane, client }: { pane: AgentsPane; client: LocalChoice } = $props()
  let made = $state.raw<'folded' | 'naming' | 'asking' | { token: string }>('folded')
  let name = $state('')
  const line = $derived(pane.program === null ? null : mcpLine(pane.program, client))
  function fold() {
    if (made === 'asking') return
    made = made === 'folded' ? 'naming' : 'folded'
    name = ''
  }
  async function make(event: Event) {
    event.preventDefault()
    if (made !== 'naming') return
    made = 'asking'
    const token = await pane.mint(name)
    made = token === null ? 'naming' : { token }
  }
</script>

{#if line !== null}
  {#if client === 'claude-code' || client === 'codex'}
    <Copyable label="Command" value={line} />
  {:else}
    {#if client === 'antigravity'}
      <p class="hint">
        In Antigravity, open the … menu at the top of the agent panel, then MCP Servers → Manage MCP Servers → View raw
        config, and add this entry to it.
      </p>
    {/if}
    <pre>{line}</pre>
    <CopyButton copy={line} look="chip" alone />
  {/if}
{/if}

{#if client === 'other'}
  <Fold label="A client on another machine?" open={made !== 'folded'} onpress={fold}>
    {#if typeof made === 'object'}
      <Copyable value={made.token} />
      <p class="hint">Shown only once.</p>
    {:else}
      <form class="make" onsubmit={(event) => void make(event)}>
        <input
          class="named"
          bind:value={name}
          placeholder="Name"
          aria-label="Name"
          spellcheck="false"
          autocomplete="off"
        />
        <button class="orden-chip" type="submit" disabled={!name.trim() || made !== 'naming'}>Create a token</button>
      </form>
    {/if}
  </Fold>
{/if}

<style>
  .make {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .named {
    flex: 1;
    min-width: 0;
    padding: var(--space-and-half) var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    transition: background var(--dur-fast) var(--ease-out);
  }
  .named::placeholder {
    color: var(--muted);
  }
  .named:focus {
    background: var(--bg);
  }
</style>
