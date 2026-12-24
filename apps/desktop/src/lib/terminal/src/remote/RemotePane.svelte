<script lang="ts">
  import { Facts, Reorder } from '../../../ui-controls/src/api'
  import { prompt, arrive } from '../../../ui-kit/src/api'
  import { invoke } from '../../../platform/src/api'
  import HostDetail from './HostDetail.svelte'
  import HostMark from './HostMark.svelte'
  import SessionsCard from './SessionsCard.svelte'
  import { destinationOf, moved } from './hosts'
  import { remote } from './hosts.svelte'

  $effect(() => {
    void remote.refresh()
  })
  let chosen = $state<string | null>(null)
  const host = $derived(chosen === null ? null : (remote.byId(chosen) ?? null))
  let problem = $state('')
  async function add() {
    problem = ''
    const typed = await prompt.ask({
      title: 'Add host',
      placeholder: 'user@host:22',
      confirmLabel: 'Add',
    })
    if (typed === null) return
    const wanted = destinationOf(typed)
    if (!wanted) {
      problem = 'Not an address'
      return
    }
    const made = await remote.make(wanted)
    if (made) chosen = made.id
  }
  const move = (id: string, to: number) => void remote.keep((kept, hosts) => moved(kept, hosts, id, to))
  const reorder = new Reorder(move)
  async function openConfig() {
    problem = ''
    await invoke('remote_config_open').catch((error: unknown) => {
      problem = String(error)
    })
  }
</script>

<div class="remote">
  {#key host?.id}
    <div class="page" in:arrive>
      {#each host ? [host] : [] as one (one.id)}
        <HostDetail host={one} onback={() => (chosen = null)} onconfig={() => void openConfig()} />
      {:else}
        <SessionsCard />
        {#if remote.hosts.length}<h3>Hosts</h3>{/if}
        <div class="card" use:reorder.list>
          {#each remote.hosts as one, at (one.id)}
            {@const about = [one.detail, one.group].filter(Boolean)}
            <div class="orden-setting" role="group" aria-label={one.name} use:reorder.row={one.id}>
              <button class="open" onclick={() => (chosen = one.id)}>
                <HostMark colour={one.colour} />
                <span class="name">
                  {one.name}
                  {#if about.length}<small><Facts parts={about} /></small>{/if}
                </span>
              </button>
              <button
                class="orden-glyph"
                disabled={at === 0}
                title="Move up"
                aria-label="Move up"
                onclick={() => move(one.id, at - 1)}
              >
                <svg viewBox="0 0 16 16"><path d="M4.5 9.5L8 6l3.5 3.5" /></svg>
              </button>
              <button
                class="orden-glyph"
                disabled={at === remote.hosts.length - 1}
                title="Move down"
                aria-label="Move down"
                onclick={() => move(one.id, at + 1)}
              >
                <svg viewBox="0 0 16 16"><path d="M4.5 6.5L8 10l3.5-3.5" /></svg>
              </button>
            </div>
          {/each}
          <button class="orden-setting add" onclick={() => void add()}>
            <span class="orden-setting-mark plus" aria-hidden="true"
              ><svg viewBox="0 0 16 16"><path d="M8 3.5v9M3.5 8h9" /></svg></span
            >
            <span class="name">Add host</span>
          </button>
        </div>

        {#if remote.file}
          <button class="orden-action" onclick={() => void openConfig()}>Open config</button>
        {/if}
      {/each}

      {#if problem}
        <p class="hint bad">{problem}</p>
      {/if}
    </div>
  {/key}
</div>

<style>
  .remote,
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
  }
  .remote :global(.orden-setting .name) {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .remote :global(.orden-setting .name small) {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .remote :global([data-reorder]) {
    --drop-edge: 0px;
  }
  .open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: default;
  }
  @media (hover: hover) {
    .open:hover,
    .add:hover {
      color: var(--text-strong);
    }
  }
  .plus svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
