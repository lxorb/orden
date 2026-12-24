<script lang="ts">
  import { unawaited } from '@orden/contracts'
  import { onMount } from 'svelte'
  import { account, Countdown, fromServer, markLeaving, request, type SignIn } from '../../accounts/src/api'
  import { dur, fade, region } from '../../platform/src/api'
  import { message } from '../../ui-kit/src/api'

  const { onend }: { onend: () => void } = $props()
  const shared = $derived(
    new Intl.ListFormat(region()).format(
      account.spaces.filter((one) => one.role === 'owner' && one.shared).map((one) => one.name),
    ),
  )
  let stage = $state<'codes' | 'sure'>('codes')
  let keptDays = $state(0)
  let code = $state('')
  let busy = $state(false)
  let wrong = $state<string | null>(null)
  const resend = new Countdown()
  let field = $state<HTMLInputElement | null>(null)
  let ticket: string | null = null
  async function step(otherwise: string, run: (me: SignIn) => Promise<void>) {
    if (!account.me || busy) return
    busy = true
    wrong = null
    try {
      await run(account.me)
    } catch (error) {
      wrong = message(error, otherwise)
    } finally {
      busy = false
    }
  }
  const mail = () =>
    step('could not reach the server', async (token) => {
      const sent = await request<{ resendIn: number; keptDays?: unknown }>('/v1/account/delete/code', {
        token,
        body: {},
      })
      keptDays = typeof sent.keptDays === 'number' && sent.keptDays > 0 ? sent.keptDays : 0
      resend.from(sent.resendIn)
      field?.focus()
    })
  const prove = () =>
    step('that code is not right', async (token) => {
      const proved = await request<{ ticket: string }>('/v1/account/delete/verify', { token, body: { code } })
      ticket = proved.ticket
      stage = 'sure'
    })
  const leave = () =>
    step('that did not work', async (me) => {
      const email = account.user?.email
      if (!email || !ticket) return
      try {
        const set = await me.lend((token) =>
          request<{ ok: true; deleteAfter?: unknown }>('/v1/account', { method: 'DELETE', token, body: { ticket } }),
        )
        markLeaving(email, set.deleteAfter)
      } catch (error) {
        if (!(fromServer(error) && error.status === 401)) throw error
        const went = await wentWith(ticket)
        if (!went?.gone) {
          await account.recheck()
          account.error = went
            ? 'Signed out elsewhere; the account was not deleted. Sign in again to delete it.'
            : 'Signed out; sign in again to see whether the account is still there.'
          account.open = true
          onend()
          return
        }
        markLeaving(email, went.on)
      }
      if (me.stands() || !account.signIn) unawaited(account.signOut('deleted'))
      onend()
    })
  async function wentWith(held: string): Promise<{ gone: boolean; on: unknown } | null> {
    try {
      const asked = await request<{ gone?: unknown; deleteAfter?: unknown }>('/v1/account/left', {
        body: { ticket: held },
      })
      return typeof asked.gone === 'boolean' ? { gone: asked.gone, on: asked.deleteAfter } : null
    } catch {
      return null
    }
  }
  onMount(() => {
    void mail()
    return () => resend.stop()
  })
</script>

<div class="leaving" transition:fade={{ duration: dur(130) }}>
  {#if stage === 'codes'}
    <form
      onsubmit={(event) => {
        event.preventDefault()
        void prove()
      }}
    >
      <label class="orden-setting setting">
        <span class="name">Code sent to <strong>{account.user?.email}</strong></span>
        <input
          class="orden-field is-value code"
          bind:this={field}
          bind:value={code}
          placeholder="000000"
          aria-label="Code"
          inputmode="numeric"
          autocomplete="one-time-code"
          spellcheck="false"
        />
      </label>
      <div class="orden-setting setting">
        <button type="button" class="orden-chip resend" disabled={busy || resend.left > 0} onclick={() => void mail()}>
          {resend.left > 0 ? `Resend in ${resend.left}s` : 'Send a new code'}
        </button>
        <button type="button" class="orden-chip" onclick={onend}>Cancel</button>
        <button type="submit" class="orden-chip" disabled={busy || !code.trim()}> Continue </button>
      </div>
    </form>
  {:else}
    {#if keptDays}
      <p class="hint">
        Your account is deleted in {keptDays} days. Signing in before then cancels the deletion. Every device is signed out
        now.
      </p>
    {/if}
    {#if shared}
      <p class="hint" transition:fade={{ duration: dur(130) }}>
        {keptDays ? 'Then also' : 'Also'} gone for everyone in {shared}.
      </p>
    {/if}
    <button class="orden-action is-danger" disabled={busy} onclick={() => void leave()}>
      {keptDays ? `Delete in ${keptDays} days` : 'Delete now'}
    </button>
    <button class="orden-action" disabled={busy} onclick={onend}>Cancel</button>
  {/if}

  {#if wrong}
    <p class="hint bad" transition:fade={{ duration: dur(130) }}>{wrong}</p>
  {/if}
</div>

<style>
  .leaving {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .name strong {
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .resend {
    margin-inline-end: auto;
  }
  .setting > .code {
    flex: none;
    inline-size: 8rem;
  }
  .hint {
    margin: var(--space-1) 0;
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.5;
  }
  .hint.bad {
    color: var(--danger);
  }
  :global(.sheet.phone) .hint {
    padding: 0 var(--touch-pad);
  }
</style>
