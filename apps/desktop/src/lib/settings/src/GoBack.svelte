<script lang="ts">
  import { account, api } from '../../accounts/src/api'
  import { modes, rollbackSteps } from '../../modes/src/api'
  import { dur, fade } from '../../platform/src/api'
  import { sync } from '../../sync-store/src/api'
  import { Hint, Select } from '../../ui-controls/src/api'
  import { workspace } from '../../workspace/src/api'
  import { settings } from './window.svelte'

  let days = $state(1)
  const back = $derived(rollbackSteps(modes.keepVersions))
  const chosen = $derived(back.includes(days) ? days : (back.at(-1) ?? 1))
  let asked = $state<{
    notes: number
    paths: string[]
    more: boolean
    at: number
    days: number
    space: string
  } | null>(null)
  let rolling = $state(false)
  let rolled = $state<number | null>(null)
  let wrong = $state<string | null>(null)
  const root = $derived(settings.space ?? workspace.activeSpace?.root ?? null)
  const spaceId = $derived(root ? sync.remoteIdFor(root) : null)
  const preview = $derived(asked?.days === chosen && asked.space === spaceId ? asked : null)
  function moment(): number {
    return Date.now() - chosen * 24 * 60 * 60 * 1000
  }
  async function look() {
    const token = account.accountToken
    if (!token || !spaceId) return
    wrong = null
    rolled = null
    try {
      const at = moment()
      const days = chosen
      const space = spaceId
      const said = await api.rollback(token, space, at, '', true)
      asked = {
        notes: said.notes + (said.left ?? 0),
        paths: said.paths ?? [],
        more: said.more === true,
        at,
        days,
        space,
      }
    } catch (error) {
      wrong = error instanceof Error ? error.message : 'That did not work.'
    }
  }
  const ROUNDS = 100
  async function roll() {
    const token = account.accountToken
    const shown = preview
    if (!token || !spaceId || !shown || rolling) return
    rolling = true
    wrong = null
    rolled = 0
    try {
      const { at, days, space } = shown
      let put = 0
      let left = 0
      for (let round = 0; round < ROUNDS; round++) {
        const done = await api.rollback(token, space, at)
        put += done.notes
        rolled = put
        left = done.partial ? (done.left ?? 0) : 0
        if (!done.partial || done.notes === 0) break
      }
      asked = left > 0 ? { notes: left, paths: [], more: false, at, days, space } : null
      if (left > 0) wrong = 'That did not work.'
      sync.nudge()
    } catch (error) {
      wrong = error instanceof Error ? error.message : 'That did not work.'
    } finally {
      rolling = false
    }
  }
</script>

{#if spaceId}
  <h3>Go back</h3>

  <div class="card">
    <div class="orden-setting setting">
      <span class="name"
        ><span class="orden-named"
          >This space, as it was<Hint
            text="How far back Go back takes this space; it says first what would change."
          /></span
        ></span
      >
      <div class="orden-setting-value">
        <Select
          plain
          value={String(chosen)}
          options={back.map((one) => ({
            value: String(one),
            label: one === 1 ? '1 day ago' : `${one} days ago`,
          }))}
          onchange={(value: string) => {
            days = Number(value)
            asked = null
          }}
          label="This space, as it was"
        />
      </div>
    </div>
  </div>

  {#if preview}
    <p class="note" transition:fade={{ duration: dur(130) }}>
      {preview.notes
        ? preview.notes === 1
          ? '1 note would go back to what it said then.'
          : `${preview.notes} notes would go back to what they said then.`
        : 'Nothing has changed since then.'}
    </p>
  {/if}

  {#if rolled !== null}
    <p class="note">
      {rolled === 1 ? '1 note went back.' : `${rolled} notes went back.`}
    </p>
  {/if}

  {#if wrong}
    <p class="hint bad">{wrong}</p>
  {/if}

  <div class="card">
    {#if preview?.notes}
      <button class="orden-action is-danger" disabled={rolling} onclick={() => void roll()}>
        {rolling ? 'Going back' : 'Go back'}
      </button>
    {:else}
      <button class="orden-action" onclick={() => void look()}> What would change? </button>
    {/if}
  </div>
{/if}

<style>
  h3 {
    margin: var(--space-3) 0 calc(-1 * var(--space-2));
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--muted-strong);
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .setting .name {
    flex: 1;
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted-strong);
    line-height: 1.6;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
  }
  .hint.bad {
    color: var(--danger);
  }
  :global(.sheet.phone) .card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    overflow: hidden;
  }
  :global(.sheet.phone) .setting {
    position: relative;
    gap: var(--touch-gap);
    min-height: var(--touch-row);
    padding: var(--space-2) var(--touch-pad);
    font-size: var(--touch-text);
  }
</style>
