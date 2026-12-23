<script lang="ts">
  import { account } from '../../accounts/src/api'
  import CodeEntry from './CodeEntry.svelte'
  import LogoTile from './LogoTile.svelte'
  import Screen from './Screen.svelte'
  import { BackLayer } from '../../ui-kit/src/api'

  const {
    name = null,
    alone = true,
    back = null,
    onaccepted = () => undefined,
    ondone,
    onalone = null,
  }: {
    name?: string | null
    alone?: boolean
    back?: (() => void) | null
    onaccepted?: () => void
    ondone: () => void
    onalone?: (() => void) | null
  } = $props()
  const WORDS = 'Log in or sign up'
  const IN = 'You are logged in'
  let field = $state<HTMLInputElement>()
  let codeEntry = $state<{ focus: () => void }>()
  let signed = $state(false)
  const asking = $derived(account.step === 'code')
  const typed = $derived(/.+@.+\..+/.test(account.email.trim()))
  $effect(() => {
    if (!asking) setTimeout(() => field?.focus({ preventScroll: true }), 300)
    else codeEntry?.focus()
  })
  let moving: ReturnType<typeof setTimeout> | undefined
  $effect(() => () => clearTimeout(moving))
  function accepted() {
    signed = true
    onaccepted()
    moving = setTimeout(ondone, 900)
  }
  function changeEmail() {
    account.step = 'email'
    account.error = null
  }
  function send() {
    if (typed && !account.busy) void account.requestCode()
  }
</script>

{#snippet head()}
  <LogoTile size={88} app={__ORDEN_APP__} assemble class="rise" />
{/snippet}

<BackLayer open={asking && !signed} onback={changeEmail} />
<Screen
  title={name ?? (signed ? IN : WORDS)}
  {head}
  back={asking && !signed ? changeEmail : back}
  primary={asking || signed
    ? null
    : {
        label: account.busy ? 'Sending' : 'Continue',
        disabled: !typed,
        busy: account.busy,
        onclick: send,
      }}
  quiet={signed || !alone || !onalone ? null : { label: 'Use without an account', onclick: onalone }}
>
  {#if name}<p class="what rise" aria-live="polite">{signed ? IN : WORDS}</p>{/if}
  {#if signed}
    <svg class="tick" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.7 2.7L16 9.5" />
    </svg>
  {:else if asking}
    <div class="stack">
      <p class="muted">Code sent to <strong>{account.email}</strong></p>
      <CodeEntry bind:this={codeEntry} onaccepted={accepted} />
      <button
        class="link"
        type="button"
        disabled={account.resendIn > 0 || account.busy}
        onclick={() => account.requestCode()}
      >
        {account.resendIn > 0 ? `Resend in ${account.resendIn}s` : 'Send a new code'}
      </button>
    </div>
  {:else}
    <form
      class="stack rise"
      onsubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <input
        bind:this={field}
        bind:value={account.email}
        class="o-field"
        type="email"
        autocomplete="email"
        placeholder="Email address"
        aria-label="Email address"
        spellcheck="false"
      />
    </form>
  {/if}
  {#if account.error && !signed}
    <p class="o-error" role="alert">{account.error}</p>
  {/if}
</Screen>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    width: 100%;
  }
  .what {
    margin: 0;
    font-size: 17px;
    line-height: 1.4;
    text-align: center;
    color: var(--muted);
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
    text-align: center;
  }
  .muted strong {
    color: var(--text);
  }
  .link {
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
    min-height: 48px;
    padding-inline: 12px;
  }
  .link:disabled {
    color: var(--muted);
    cursor: default;
  }
  .tick {
    width: 40px;
    height: 40px;
    fill: none;
    stroke: var(--success);
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
