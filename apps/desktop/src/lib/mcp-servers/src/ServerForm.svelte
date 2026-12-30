<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { AddSetting, DetailHead, FieldSetting, Segmented, Setting } from '../../ui-controls/src/api'
  import { Cross } from '../../ui-kit/src/api'
  import { draftOf, madeOf, type ServerView } from './mcp'
  import { mcp } from './servers.svelte'

  const RUNS = [
    { value: 'stdio', label: 'On this computer' },
    { value: 'http', label: 'At a URL' },
  ] as const
  const {
    view,
    onback,
    onsaved,
  }: { view: ServerView | null; onback: () => void; onsaved: (made: ServerView) => void } = $props()
  const draft = $state(untrack(() => draftOf(view)))
  let replacing = $state<Record<number, boolean>>({})
  let problem = $state('')
  let saving = $state(false)
  const stdio = $derived(draft.kind === 'stdio')
  function addRow() {
    draft.rows.push({ name: '', value: '', saved: false })
  }
  function dropRow(at: number) {
    draft.rows.splice(at, 1)
    replacing = {}
  }
  let left = false
  onDestroy(() => (left = true))
  async function save() {
    const made = madeOf(draft, view)
    if ('problem' in made) {
      problem = made.problem
      return
    }
    problem = ''
    saving = true
    const saved = await mcp.save(made.server, made.secrets)
    saving = false
    if (saved && !left) onsaved(saved)
  }
</script>

<DetailHead {onback} title={view ? `Edit ${view.name}` : 'Add server'} />

<div class="orden-box">
  <FieldSetting label="Name" value={draft.name} ontext={(text: string) => (draft.name = text)} placeholder="Files" />
  <Setting label="Runs">
    <Segmented
      label="Runs"
      options={RUNS}
      value={draft.kind}
      onpick={(kind: typeof draft.kind) => (draft.kind = kind)}
    />
  </Setting>
  {#if stdio}
    <FieldSetting
      label="Command"
      mono
      value={draft.command}
      ontext={(text: string) => (draft.command = text)}
      placeholder="npx"
    />
    <FieldSetting
      label="Arguments"
      mono
      value={draft.args}
      ontext={(text: string) => (draft.args = text)}
      placeholder="-y @modelcontextprotocol/server-everything"
    />
    <FieldSetting
      label="Working folder"
      mono
      value={draft.cwd}
      ontext={(text: string) => (draft.cwd = text)}
      placeholder="Optional"
    />
  {:else}
    <FieldSetting
      label="URL"
      mono
      value={draft.url}
      ontext={(text: string) => (draft.url = text)}
      placeholder="https://example.com/mcp"
    />
  {/if}
</div>

<h3>{stdio ? 'Environment variables' : 'Headers'}</h3>
<div class="orden-box">
  {#each draft.rows as row, at (at)}
    <div class="orden-setting pair" role="group" aria-label={row.name || (stdio ? 'Variable' : 'Header')}>
      <input
        class="orden-field is-value mono key"
        bind:value={row.name}
        placeholder={stdio ? 'API_KEY' : 'Authorization'}
        aria-label={stdio ? 'Variable name' : 'Header name'}
        spellcheck="false"
        autocomplete="off"
      />
      {#if row.saved && !replacing[at]}
        <span class="value saved">Saved</span>
        <button class="orden-chip is-quiet" onclick={() => (replacing = { ...replacing, [at]: true })}>Replace</button>
      {:else}
        <input
          class="orden-field is-value mono value"
          type="password"
          bind:value={row.value}
          placeholder={row.saved ? 'New value' : 'Value'}
          aria-label="Value"
          spellcheck="false"
          autocomplete="off"
        />
      {/if}
      <button class="orden-glyph" title="Remove" aria-label="Remove" onclick={() => dropRow(at)}>
        <Cross small />
      </button>
    </div>
  {/each}
  <AddSetting label={stdio ? 'Add variable' : 'Add header'} onadd={addRow} />
</div>

{#if problem}
  <p class="hint bad">{problem}</p>
{/if}

<div class="actions orden-acts">
  <button class="orden-button is-quiet" onclick={onback}>Cancel</button>
  <button class="orden-button" disabled={saving} onclick={() => void save()}>{view ? 'Save' : 'Add'}</button>
</div>

<style>
  .mono {
    font-family: var(--font-mono);
  }
  .pair {
    gap: var(--space-2);
  }
  .pair .key,
  .pair .value {
    flex: 1;
    min-width: 0;
  }
  .saved {
    flex: 1;
    color: var(--muted-strong);
    font-size: var(--text-sm);
  }
</style>
