<script lang="ts">
  import { account, api, type RemoteSession, type SignIn } from '../../accounts/src/api'
  import { Glyph } from '../../ui-controls/src/api'
  import MonitorX from 'lucide/dist/esm/icons/monitor-x.mjs'
  import { localDate } from '../../platform/src/api'

  const { tried }: { tried: (run: () => Promise<unknown>) => Promise<void> } = $props()
  let sessions = $state.raw<RemoteSession[] | 'unread' | 'offline'>('unread')
  async function read(me: SignIn) {
    const said = await api.sessions(me).then(
      (one) => one.sessions,
      () => 'offline' as const,
    )
    if (me.stands()) sessions = said
  }
  $effect(() => {
    sessions = 'unread'
    if (account.me) void read(account.me)
  })
  const end = (which: RemoteSession | 'others') =>
    tried(async () => {
      if (!account.me) return
      await (which === 'others' ? api.endOtherSessions(account.me) : api.endSession(account.me, which.id))
      if (typeof sessions === 'string') return
      sessions = sessions.filter((one) => (which === 'others' ? one.current : one.id !== which.id))
    })
  const when = (stamp: number | null) =>
    stamp === null ? 'Never' : localDate(stamp, { dateStyle: 'short', timeStyle: 'short' })
</script>

<svelte:window ononline={() => sessions === 'offline' && account.me && void read(account.me)} />

<h3>Signed in on</h3>

<div class="card">
  {#if sessions === 'offline'}
    <div class="orden-setting setting"><span class="text" role="status">Offline</span></div>
  {:else if sessions !== 'unread'}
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
      <button class="orden-action is-danger" onclick={() => void end('others')}
        ><Glyph node={MonitorX} />End every other session</button
      >
    {/if}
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
