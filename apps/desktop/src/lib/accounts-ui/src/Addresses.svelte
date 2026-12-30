<script lang="ts">
  import { InOrder, quietly } from '../../platform/src/api'
  import { untrack } from 'svelte'
  import { account, request } from '../../accounts/src/api'
  import { EditRow, EditSheet } from '../../ui-controls/src/api'

  interface Held {
    email: string
    second: string | null
  }
  const order = new InOrder()
  let held = $state.raw<Held | 'asked' | 'failed'>('asked')
  const second = $derived(typeof held === 'object' ? held.second : null)
  let adding = $state<'primary' | 'second' | null>(null)
  let address = $state('')
  let sent = $state(false)
  let code = $state('')
  async function asked<T>(path: string, options: Parameters<typeof request>[1] = {}) {
    if (!account.me) throw new Error('signed out')
    return await request<T>(`/v1/account/addresses${path}`, { token: account.me, ...options })
  }
  function took(now: Held) {
    held = now
    if (account.user && account.user.email !== now.email) void account.reread()
  }
  function load() {
    held = 'asked'
    const newest = order.ask()
    void asked<Held>('').then(
      (now) => {
        if (newest()) took(now)
      },
      (error: unknown) => {
        if (newest()) held = 'failed'
        quietly(error)
      },
    )
  }
  $effect(() => {
    if (!account.me) return
    untrack(() => {
      start(null)
      load()
    })
  })
  function start(as: typeof adding) {
    adding = as
    address = ''
    sent = false
    code = ''
  }
  function saved() {
    if (sent) adding = null
    else sent = true
  }
  const mail = () => asked('/code', { body: { email: address } })
  async function change(path: string, options: Parameters<typeof request>[1]) {
    took(await asked<Held>(path, options))
  }
  const confirm = () => change('', { body: { email: address, code, as: adding } })
</script>

<EditRow label="Email" value={account.user?.email ?? null} onedit={() => start('primary')} />
<EditRow
  label="Second email"
  value={second}
  empty={held === 'failed' ? 'Could not load' : held === 'asked' ? '' : 'None'}
  word={held === 'failed' ? 'Retry' : 'Edit'}
  onedit={held === 'failed' ? load : () => start('second')}
/>

<EditSheet
  open={adding !== null}
  title={adding === 'primary' ? 'Change email' : second ? 'Second email' : 'Add a second email'}
  word={sent ? 'Confirm' : 'Send code'}
  ready={!!address.trim() && (!sent || !!code.trim())}
  onsave={() => (sent ? confirm() : mail())}
  onsaved={saved}
  onclose={() => (adding = null)}
>
  {#snippet children(act: (work: () => unknown) => void, busy: boolean)}
    {#if adding === 'second' && second}
      <div class="current">
        <span class="what">{second}</span>
        <button
          type="button"
          class="orden-chip"
          disabled={busy}
          onclick={() => act(() => change('/second/primary', { method: 'POST' }))}>Make primary</button
        >
        <button
          type="button"
          class="orden-chip is-danger"
          disabled={busy}
          onclick={() => act(() => change('/second', { method: 'DELETE' }))}>Remove</button
        >
      </div>
    {/if}
    <label
      >{adding === 'primary' ? 'New email' : second ? 'Another second email' : 'Second email'}<input
        class="orden-field"
        type="email"
        bind:value={address}
        placeholder="you@example.com"
        spellcheck="false"
        disabled={sent}
        data-lands
      /></label
    >
    {#if sent}
      <label
        >Code sent to {address}<input
          class="orden-field"
          bind:value={code}
          placeholder="000000"
          aria-label="Code"
          inputmode="numeric"
          autocomplete="one-time-code"
          spellcheck="false"
        /></label
      >
    {/if}
    {#if adding === 'primary'}
      <p class="note">You will sign in with the new address. The old one gets a link to undo it for 7 days.</p>
    {/if}
  {/snippet}
</EditSheet>

<style>
  .current {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .current .what {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
