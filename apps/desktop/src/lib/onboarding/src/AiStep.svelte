<script lang="ts">
  import { type LocalPlans, localCli } from '../../ai-providers/src/api'
  import { type Brand, type Compatible, MORE_AI, type Plan, PLANS } from './catalog'
  import { type Connecting, connectCompatible, connectKey, failed, signInKind, signInWith } from './connect'
  import { keyKindOf, type KeyedKind, offersApiKey } from './flow'
  import Logo from './Logo.svelte'
  import { Picking } from './picking.svelte'
  import RequestRow from './RequestRow.svelte'
  import Screen from './Screen.svelte'
  import SearchField from './SearchField.svelte'
  import { setup } from './setup-state.svelte'

  type Row = { state: 'busy' } | Exclude<Connecting, { state: 'failed' }>
  let plans = $state.raw<LocalPlans | null>(null)
  const FROM_KEY: Record<KeyedKind, Plan> = {
    anthropic: 'claude',
    openai: 'chatgpt',
    gemini: 'gemini',
  }
  const offered = PLANS.filter((one) => signInKind(one.id) !== null || offersApiKey(setup.answers.code))
  let rows = $state.raw<Record<string, Row | undefined>>({})
  let trouble = $state('')
  let typed = $state('')
  let target = $state.raw<Compatible | 'any' | null>(null)
  let field = $state<HTMLInputElement>()
  let keyTimer: ReturnType<typeof setTimeout> | undefined
  const more = new Picking(MORE_AI)
  const connected = $derived(Object.keys(rows).some((id) => standing(id) === 'in'))
  $effect(() => () => clearTimeout(keyTimer))
  function standing(id: string) {
    const row = rows[id]
    if (row?.state !== 'waiting') return row?.state ?? 'idle'
    if (plans?.of(row.id).state === 'in') return 'in'
    return plans?.awaits(row.id) ? 'waiting' : 'idle'
  }
  async function connecting(id: string, how: () => Promise<Connecting>): Promise<boolean> {
    const mine: Row = { state: 'busy' }
    trouble = ''
    rows = { ...rows, [id]: mine }
    const said = await how().catch((error: unknown) => failed(error, 'Could not sign in.'))
    if (said.state !== 'failed') {
      rows = { ...rows, [id]: said }
      return true
    }
    trouble = said.said
    if (rows[id] === mine) rows = { ...rows, [id]: undefined }
    return false
  }
  function signIn(plan: Plan) {
    if (signInKind(plan) === null) openKey('any')
    else
      void connecting(plan, async () => {
        plans = (await localCli()).plans
        return signInWith(plan)
      })
  }
  function openKey(to: Compatible | 'any') {
    target = to
    typed = ''
    setTimeout(() => field?.focus({ preventScroll: true }), 150)
  }
  function connect(provider: Compatible) {
    if (provider.keyed) openKey(provider)
    else void connecting(provider.id, () => connectCompatible(provider, ''))
  }
  async function takeKey() {
    const key = typed.trim()
    const to = target
    if (!key || !to) return
    const kind = keyKindOf(key)
    const via =
      to === 'any'
        ? kind && { id: FROM_KEY[kind], how: () => connectKey(kind, key) }
        : { id: to.id, how: () => connectCompatible(to, key) }
    if (!via || rows[via.id]?.state === 'busy') return
    const taken = await connecting(via.id, via.how)
    if (taken && target === to && typed.trim() === key) target = null
  }
  function typing() {
    clearTimeout(keyTimer)
    if (target === 'any' && keyKindOf(typed)) keyTimer = setTimeout(() => void takeKey(), 600)
  }
</script>

{#snippet row(one: Brand, label: string, press: () => void)}
  {@const now = standing(one.id)}
  <div class="o-row">
    <span class="ico"><Logo {...one} size={17} /></span>
    <span>{one.name}</span>
    {#if now === 'in'}
      <span class="o-done" role="status" aria-label="Connected">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </span>
    {:else}
      <button
        class="orden-chip o-end"
        type="button"
        disabled={now !== 'idle'}
        aria-busy={now !== 'idle'}
        onclick={press}
      >
        {#if now === 'idle'}{label}{:else}<span class="spin" aria-hidden="true"></span>{/if}
      </button>
    {/if}
  </div>
{/snippet}

<Screen
  title="Connect your AI"
  primary={{ label: 'Continue', disabled: !connected, onclick: () => setup.next('ai') }}
  quiet={{ label: 'Skip', onclick: () => setup.next('ai') }}
>
  <div class="o-list rise">
    {#each offered as one (one.id)}
      {@render row(one, signInKind(one.id) ? 'Sign in' : 'Connect', () => signIn(one.id))}
    {/each}
    {#if !more.others}
      <button class="o-row open" type="button" onclick={() => more.turn(true)}>
        <span class="ico"
          ><svg class="dots" viewBox="0 0 24 24" aria-hidden="true"
            ><circle cx="6" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18" cy="12" r="1.8" /></svg
          ></span
        >
        <span>Other</span>
        <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      </button>
    {/if}
  </div>

  {#if more.others}
    <div class="o-pane pane-in">
      <SearchField of={more} label="Connect your AI" />
      <div class="o-list more">
        {#each more.found as one (one.id)}
          {#if one.baseUrl}
            {@render row(one, 'Connect', () => connect(one))}
          {:else}
            <RequestRow {...one} />
          {/if}
        {/each}
        {#if more.asked}
          <RequestRow {...more.asked} />
        {/if}
      </div>
    </div>
  {/if}

  {#if target}
    <form
      class="key pane-in"
      onsubmit={(event) => {
        event.preventDefault()
        void takeKey()
      }}
    >
      <input
        bind:this={field}
        bind:value={typed}
        oninput={typing}
        class="o-field"
        type="password"
        placeholder="API key"
        aria-label="API key"
        autocomplete="off"
        spellcheck="false"
      />
    </form>
  {:else if offersApiKey(setup.answers.code)}
    <button class="orden-button is-quiet skip" type="button" onclick={() => openKey('any')}>Use an API key</button>
  {/if}

  {#if trouble}<p class="o-error" role="alert">{trouble}</p>{/if}
</Screen>

<style>
  .open {
    background: none;
  }
  .open:hover {
    background: var(--surface-2);
  }
  .ico {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--surface-2);
    flex: none;
  }
  .dots {
    width: 17px;
    height: 17px;
    fill: currentColor;
  }
  .chev {
    width: 16px;
    height: 16px;
    margin-inline-start: auto;
    fill: none;
    stroke: var(--muted);
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .more {
    max-height: min(34vh, 300px);
    overflow-y: auto;
  }
  .spin {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid currentColor;
    border-right-color: transparent;
    animation: turn 0.7s linear infinite;
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
  .key {
    width: 100%;
    display: flex;
    justify-content: center;
  }
  .skip {
    color: var(--accent);
    font-size: var(--text-base);
  }
  @media (prefers-reduced-motion: reduce) {
    .spin {
      animation: none;
    }
  }
</style>
