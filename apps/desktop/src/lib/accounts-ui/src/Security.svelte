<script lang="ts">
  import { untrack } from 'svelte'
  import { account } from '../../accounts/src/api'
  import { api, type RemoteSession } from '../../accounts/src/api'
  import { Glyph } from '../../ui-controls/src/api'
  import MonitorX from 'lucide/dist/esm/icons/monitor-x.mjs'
  import { localDate } from '../../platform/src/api'

  let sessions = $state.raw<RemoteSession[]>([])
  const still = (token: string) => account.accountToken === token
  async function look() {
    const token = account.accountToken
    if (!token) return
    const listed = await api.sessions(token).then(
      (one) => one.sessions,
      () => null,
    )
    if (listed && still(token)) sessions = listed
  }
  $effect(() => {
    if (!account.accountToken) return
    untrack(() => {
      sessions = []
    })
    void look()
  })
  async function end(session: RemoteSession) {
    const token = account.accountToken
    if (!token) return
    await api.endSession(token, session.id).catch(() => undefined)
    if (still(token)) await look()
  }
  async function endOthers() {
    const token = account.accountToken
    if (!token) return
    await api.endOtherSessions(token).catch(() => undefined)
    if (still(token)) await look()
  }
  const when = (stamp: number | null) =>
    stamp === null ? 'Never' : localDate(stamp, { dateStyle: 'short', timeStyle: 'short' })
</script>

<h3>Signed in on</h3>

<div class="card">
  {#each sessions as session (session.id)}
    <div class="orden-setting setting">
      <span class="name">
        {session.name || 'A device'}
        {#if session.current}<small>this one</small>{/if}
      </span>
      <span class="text">{when(session.lastUsedAt)}</span>
      {#if !session.current}
        <button class="orden-chip is-danger" onclick={() => void end(session)}>End</button>
      {/if}
    </div>
  {/each}
  {#if sessions.length > 1}
    <button class="orden-action is-danger" onclick={() => void endOthers()}
      ><Glyph node={MonitorX} />End every other session</button
    >
  {/if}
</div>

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
  .text {
    overflow: hidden;
    color: var(--muted-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    margin-inline-start: var(--space-2);
    font-size: var(--text-xs);
    color: var(--muted);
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
  :global(.sheet.phone) .setting + .setting::before {
    content: '';
    position: absolute;
    top: 0;
    inset-inline-start: var(--touch-pad);
    inset-inline-end: 0;
    height: 1px;
    background: var(--line);
  }
</style>
