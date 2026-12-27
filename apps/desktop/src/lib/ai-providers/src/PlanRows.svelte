<script module lang="ts">
  const signingInCode = onceLoaded(() => import('./local/signin'))
</script>

<script lang="ts">
  import { onceLoaded, pressLoaded } from '@orden/contracts'
  import { signInToPlan, signInTrouble, signOutOfPlan } from './chatgpt'
  import { ai } from './store.svelte'
  import ChatGptMark from './ChatGptMark.svelte'
  import { PROGRAMS } from './local/programs'
  import { type LocalAccount, plans } from './local/status.svelte'
  import { limitSentence } from './local/trouble'
  import { KINDS, type LocalKind } from './kinds'
  import type { Provider } from './providers'
  import { message } from '../../ui-kit/src/api'
  import { dur, slide, openExternal } from '../../platform/src/api'

  interface Props {
    provider: Provider
    kind: LocalAccount['kind']
    refresh: (provider: Provider) => Promise<void>
    trouble: (said: string) => void
  }
  const { provider, kind, refresh, trouble }: Props = $props()
  let signingIn = $state(false)
  let signIns = 0
  const plan = $derived(plans.of(provider.id))
  const pages = $derived(PROGRAMS[kind === 'chatgpt' ? 'codex' : kind])
  const seen = $derived(ai.seen[provider.id])
  const limited = $derived.by(() => {
    const { limit } = plan
    if (!limit || limit.state === 'fine') return ''
    return limit.state === 'near' ? `Your ${KINDS[kind].plan} plan is near its limit.` : limitSentence(kind, limit)
  })
  async function signInTo(kind: LocalKind) {
    const { program } = plan
    if (!program) return
    const [account, tell] = [{ id: provider.id, kind }, trouble]
    const { signIn } = await pressLoaded(signingInCode)
    try {
      await signIn(account, program)
      plans.watch(account)
    } catch (error) {
      tell(message(error, 'Could not sign in.'))
    }
  }
  async function continueWithChatgpt() {
    const mine = ++signIns
    const [account, again, tell] = [provider, refresh, trouble]
    signingIn = true
    tell('')
    try {
      await signInToPlan(account.id)
      await again(account)
    } catch (error) {
      tell(signInTrouble(error))
    } finally {
      if (signIns === mine) signingIn = false
    }
  }
  function signOutOfChatgpt() {
    const tell = trouble
    void signOutOfPlan(provider.id).catch((error: unknown) => tell(message(error, 'Could not sign out.')))
  }
</script>

<div class="orden-setting">
  <span class="name">Account</span>
  <div class="row">
    {#if plan.state === 'unknown' && (kind === 'chatgpt' || !plan.program)}
      <span class="hint">Asking…</span>
    {:else if kind === 'chatgpt'}
      {#if plan.state === 'in'}
        <span class="hint">{plan.account ?? 'Signed in'}</span>
        <button class="orden-chip is-danger" onclick={signOutOfChatgpt}> Sign out </button>
      {:else}
        {#if signingIn || seen}<span class="hint">{signingIn ? 'Asking…' : seen}</span>{/if}
        <button class="orden-chip continue" onclick={() => void continueWithChatgpt()}>
          <ChatGptMark />
          Continue with ChatGPT
        </button>
      {/if}
    {:else if plan.state === 'missing'}
      <span class="hint">Not installed</span>
      <button class="orden-chip" onclick={() => void openExternal(pages.install)}> Install </button>
      <button class="orden-chip" onclick={() => void plans.check({ id: provider.id, kind })}> Check again </button>
    {:else if plan.state === 'in'}
      <span class="hint" title={plan.account ?? ''}>
        {plan.plan === 'API key' ? 'API key' : plan.plan ? `${plan.plan} plan` : 'Signed in'}
      </span>
    {:else}
      {#if seen}<span class="hint">{seen}</span>{/if}
      <button class="orden-chip" disabled={!plan.program} onclick={() => void signInTo(kind)}>
        {seen ? 'Sign in here' : 'Sign in'}
      </button>
    {/if}
  </div>
</div>
{#if limited}
  <div class="orden-setting" transition:slide={{ duration: dur(160) }}>
    <span class="name hint">{limited}</span>
    <button class="orden-chip" onclick={() => void openExternal(pages.usage)}> Manage usage </button>
  </div>
{/if}

<style>
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name.hint {
    white-space: normal;
  }
  .row {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .continue {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
