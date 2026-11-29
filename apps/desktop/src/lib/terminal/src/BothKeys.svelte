<script lang="ts">
  import { Switch } from '../../ui-controls/src/api'
  import { segmented } from '../../ui-kit/src/api'
  import { bothRows, type BothRow } from './both-rows'
  import { shells, type Way } from './shells.svelte'

  const OWNERS: readonly (readonly [Way, string])[] = [
    ['app', 'Orden'],
    ['shell', 'Terminal'],
  ]
  const rows = $derived(bothRows())
  const wayOf = (row: BothRow): Way => (row.locked ? 'shell' : (shells.ways[row.ids[0] ?? ''] ?? row.initial))
  const chosen = $derived(rows.some((row) => row.ids.some((id) => shells.ways[id] !== undefined)))
  function give(row: BothRow, way: Way | null) {
    for (const id of row.ids) shells.setWay(id, way)
  }
</script>

<div class="both">
  <p class="hint">
    These keys run something in Orden and also mean something to a terminal. Choose who gets each key while a terminal
    has focus.
  </p>
  <div class="card">
    <div class="orden-setting">
      <span class="name">
        <span class="what">Ask the first time</span>
        <small>The first press of a key below asks once; off uses the choice shown.</small>
      </span>
      <Switch on={shells.asksFirst} label="Ask the first time" onchange={(on: boolean) => shells.setAsksFirst(on)} />
    </div>
  </div>
  <div class="card">
    {#each rows as row (row.ids.join(' '))}
      {@const way = wayOf(row)}
      <div class="orden-setting row" role="group" aria-label={row.keys}>
        <span class="slot"><span class="key">{row.keys}</span></span>
        <span class="name">
          <span class="what"
            >{row.label}{#if row.mine}<span class="mine">your key</span>{/if}</span
          >
          <small>Terminal: {row.says}</small>
          {#if row.locked}<small>Always the terminal’s</small>
          {:else if row.still && way === 'shell'}<small>Orden still has it on <b>{row.still}</b></small>{/if}
        </span>
        <div class="orden-segmented" role="radiogroup" aria-label={row.keys} use:segmented>
          {#each OWNERS as [value, said] (value)}
            <button
              type="button"
              role="radio"
              aria-checked={way === value}
              class:on={way === value}
              disabled={row.locked}
              onclick={() => give(row, value)}>{said}</button
            >
          {/each}
        </div>
        <button
          class="orden-glyph"
          disabled={row.locked || way === row.initial}
          title="Reset"
          aria-label="Reset"
          onclick={() => give(row, null)}
        >
          <svg viewBox="0 0 16 16"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M4.4 2.6v2.6h2.6" /></svg>
        </button>
      </div>
    {:else}
      <div class="orden-setting"><span class="name">No key is both right now.</span></div>
    {/each}
  </div>
  <div class="card">
    <button class="orden-action" disabled={!chosen} onclick={() => shells.forgetWays()}>Back to the defaults</button>
  </div>
</div>

<style>
  .both {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: 100%;
  }
  .hint {
    margin: 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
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
  .name b {
    font-family: var(--font-mono);
    font-weight: inherit;
    color: var(--text);
  }
  .row {
    gap: var(--space-3);
  }
  .slot {
    flex: 0 0 9.5rem;
    min-width: 0;
  }
  .key {
    display: inline-block;
    max-width: 100%;
    padding: 3px 8px;
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mine {
    margin-inline-start: var(--space-2);
    padding: 0 5px;
    border: 1px solid var(--accent);
    border-radius: var(--radius-sm);
    color: var(--accent);
    font-size: var(--text-xs);
  }
  .orden-segmented {
    flex: none;
  }
</style>
