<script lang="ts">
  import { Mascot } from '../../mascot/src/api'
  import { localNumber } from '../../platform/src/api'
  import { when } from '../../ui-controls/src/api'
  import { Facts } from '../../ui-kit/src/api'
  import { log } from '../../platform/src/api'
  import { modes } from '../../modes/src/api'
  import { dur, fade } from '../../platform/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { type Answer, type Clash, record } from '../../sync-mirror/src/api'
  import { sync } from '../../sync-store/src/api'
  import { nameOf, rootedAt } from '../../platform/src/api'
  import { syncedCopies } from '../../foreign/src/api'
  import { asking, scan, type Engine } from '../../sync-client/src/api'
  import { workspace } from '../../workspace/src/api'
  import { Hint } from '../../ui-controls/src/api'
  import { shownName } from '@orden/markdown/note-name'
  import { shownPath } from '@orden/markdown/shown'

  interface Shown {
    at: number
    space: string
    pulled: number
    pushed: number
    clashed: number
    failed: string | null
  }
  const SHOWN = 20
  let logged = $state<Shown[]>([])
  $effect(() => {
    const engine = asking.engine
    if (!engine) return
    let live = true
    const read = () =>
      void logOf(engine)
        .then((rows) => {
          if (live) logged = rows
        })
        .catch((error: unknown) => log('warn', `sync: the pass log would not read: ${String(error)}`))
    read()
    const stop = engine.on('pass', read)
    return () => {
      live = false
      stop()
    }
  })
  async function logOf(engine: Engine): Promise<Shown[]> {
    const [rows, spaces] = await engine.store.read([scan('log'), scan('spaces')])
    const nameFor = (id: string | null) => {
      const root = spaces.find((one) => one.space_id === id)?.root
      if (root === undefined) return id ?? ''
      return rootedAt(workspace.spaces, root)?.name ?? nameOf(root)
    }
    return rows
      .slice(-SHOWN)
      .reverse()
      .map((row) => ({
        at: row.at,
        space: nameFor(row.space),
        pulled: row.pulled ?? 0,
        pushed: row.pushed ?? 0,
        clashed: 0,
        failed: row.failed,
      }))
  }
  const passes = $derived(asking.engine ? logged : record.passes.slice(0, SHOWN))
  const rules = [
    { value: 'both', label: 'Keep both copies' },
    { value: 'newest', label: 'Let the newest win' },
    { value: 'ask', label: 'Ask me each time' },
  ]
  const copies = $derived(syncedCopies(asking.engine))
  let removing = $state(false)
  let copiesGone = $state(false)
  async function removeCopies() {
    removing = true
    try {
      await copies.remove()
      copiesGone = true
    } catch (error) {
      log('warn', `sync: conflict copies stayed on the account - ${String(error)}`)
    } finally {
      removing = false
    }
  }
  async function settle(clash: Clash, answer: Answer) {
    await record.settle(clash, answer)
    sync.nudge()
  }
  function shortPath(path: string): string {
    return shownPath(path.split(/[\\/]/).slice(-2).join('/'))
  }
</script>

{#if !asking.engine}
  <h3>When the same note was written twice</h3>

  <div class="card">
    <div class="orden-setting setting">
      <span class="name"
        ><span class="orden-named"
          >On two devices<Hint text="What happens when one note was changed on two devices before they synced." /></span
        ></span
      >
      <div class="orden-setting-value">
        <Select
          plain
          value={modes.conflicts}
          options={rules}
          onchange={(value: string) => modes.setConflicts(value)}
          label="On two devices"
        />
      </div>
    </div>
  </div>
{/if}

{#if asking.engine && asking.held.length}
  <h3>Waiting for you</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    {#each asking.held as note (note.id)}
      <button class="orden-action held" onclick={() => void asking.revisit(note)}>
        <span class="name">{shownName(note.name)}</span>
        <span class="hint">{when(note.theirs.at, 'short')}</span>
      </button>
    {/each}
  </div>
{:else if !asking.engine && record.clashes.length}
  <h3>Waiting for you</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    {#each record.clashes as clash (clash.path)}
      <div class="clash">
        <span class="name">{shortPath(clash.path)}</span>
        <span class="hint">{when(clash.at, 'short')}</span>
        <div class="answers">
          <button class="orden-chip" onclick={() => void settle(clash, 'mine')}> Keep mine </button>
          <button class="orden-chip" onclick={() => void settle(clash, 'theirs')}> Take theirs </button>
          <button class="orden-chip" onclick={() => void settle(clash, 'both')}> Keep both </button>
        </div>
      </div>
    {/each}
  </div>
{/if}

{#if copies.count && !copiesGone}
  <h3 transition:fade={{ duration: dur(130) }}>Conflict copies from other apps</h3>

  <div class="card" transition:fade={{ duration: dur(130) }}>
    <button class="orden-action held" disabled={removing} onclick={() => void removeCopies()}>
      <span class="name">Remove from sync</span>
      <span class="hint">{localNumber(copies.count)}</span>
    </button>
  </div>
{/if}

<h3>What synced</h3>

{#if !passes.length}
  <div class="hint found">
    <Mascot mood="bored" size={32} />
    <p>Nothing here.</p>
  </div>
{:else}
  <div class="card">
    {#each passes as pass, at (at)}
      <div class="pass" class:bad={!!pass.failed}>
        <span class="at">{when(pass.at, 'short')}</span>
        <span class="what">
          {#if pass.failed}
            {pass.failed}
          {:else}
            <Facts
              parts={[
                pass.pulled ? `${pass.pulled} down` : '',
                pass.pushed ? `${pass.pushed} up` : '',
                pass.clashed ? `${pass.clashed} waiting` : '',
              ]}
            />
          {/if}
        </span>
        <span class="where">{pass.space}</span>
      </div>
    {/each}
  </div>

  {#if !asking.engine}
    <div class="card">
      <button class="orden-action" onclick={() => record.clear()}>Clear the list</button>
    </div>
  {/if}
{/if}

<style>
  h3 {
    margin: var(--space-3) 0 calc(-1 * var(--space-2));
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--muted-strong);
  }
  h3:first-child,
  :global(.orden-pane-head) + h3 {
    margin-top: 0;
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .setting .name {
    flex: 1;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.5;
  }
  :global(.sheet.phone) .card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: hidden;
  }
  :global(.sheet.phone) .pass,
  :global(.sheet.phone) .clash {
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
  :global(.sheet.phone) .setting {
    position: relative;
    gap: var(--touch-gap);
    min-height: var(--touch-row);
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
  .clash {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    width: 100%;
    padding: var(--space-2) 0;
  }
  .clash .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .answers {
    display: flex;
    gap: var(--space-2);
    width: 100%;
  }
  .held {
    gap: var(--space-3);
  }
  .held .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :global(.sheet.phone) .held {
    padding: 0 var(--touch-pad);
  }
  .pass {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    width: 100%;
    min-height: 26px;
    font-size: var(--text-sm);
    color: var(--muted-strong);
  }
  .pass .at {
    flex: none;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
  .pass .what {
    flex: 1;
    min-width: 0;
  }
  .pass .where {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pass.bad .what {
    color: var(--danger);
  }
  .found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .found p {
    margin: 0;
  }
</style>
