<script lang="ts">
  import { account, api, type RemoteSession, type SignIn } from '../../accounts/src/api'
  import { Glyph } from '../../ui-controls/src/api'
  import MonitorX from 'lucide/dist/esm/icons/monitor-x.mjs'
  import { localDate, quietly } from '../../platform/src/api'

  const { tried }: { tried: (run: () => Promise<unknown>) => Promise<void> } = $props()
  let sessions = $state.raw<RemoteSession[] | 'unread' | 'offline'>('unread')
  async function read(me: SignIn) {
    const said = await api.sessions(me).then(
      (one) => one.sessions,
      (error: unknown) => {
        quietly(error)
        return 'offline' as const
      },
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
    <div class="orden-setting setting"><span class="text orden-one-line" role="status">Offline</span></div>
  {:else if sessions !== 'unread'}
    {#each sessions as session (session.id)}
      <div class="orden-setting setting">
        <span class="name">
          {session.name || 'A device'}
          {#if session.current}<small>this one</small>{/if}
        </span>
        <span class="text orden-one-line">{when(session.lastUsedAt)}</span>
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
  .text {
    color: var(--muted-strong);
  }
  small {
    margin-inline-start: var(--space-2);
    font-size: var(--text-xs);
    color: var(--muted);
  }
</style>
