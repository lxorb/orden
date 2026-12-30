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
  const { form } = account
  const WORDS = 'Log in or sign up'
  const IN = 'You are logged in'
  let field = $state<HTMLInputElement>()
  let codeEntry = $state<{ focus: () => void }>()
  const signed = $derived(form.step === 'in')
  const asking = $derived(form.step === 'code')
  const waiting = $derived(form.step === 'waiting')
  const typed = $derived(/.+@.+\..+/.test(form.email.trim()))
  $effect(() => {
    if (form.step === 'email') setTimeout(() => field?.focus({ preventScroll: true }), 300)
    else codeEntry?.focus()
  })
  $effect(() => {
    if (!signed) return
    const moving = setTimeout(ondone, 900)
    return () => clearTimeout(moving)
  })
  const changeEmail = () => form.changeEmail()
  function send() {
    if (typed && !form.busy) void form.requestCode()
  }
</script>

{#snippet head()}
  <LogoTile size={88} app={__ORDEN_APP__} assemble class="rise" />
{/snippet}

<BackLayer open={asking} onback={changeEmail} />
<Screen
  title={name ?? (signed ? IN : waiting ? '' : WORDS)}
  {head}
  back={asking ? changeEmail : back}
  {waiting}
  primary={asking || signed || waiting
    ? null
    : {
        label: form.busy ? 'Sending' : 'Continue',
        disabled: !typed,
        busy: form.busy,
        onclick: send,
      }}
  quiet={signed || waiting || !alone || !onalone ? null : { label: 'Use without an account', onclick: onalone }}
>
  {#if name && !waiting}<p class="what rise" aria-live="polite">{signed ? IN : WORDS}</p>{/if}
  {#if signed}
    <svg class="tick" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" /><path d="M8 12.5l2.7 2.7L16 9.5" />
    </svg>
  {:else if asking}
    <div class="stack">
      <p class="muted">Code sent to <strong>{form.email}</strong></p>
      <CodeEntry bind:this={codeEntry} {onaccepted} />
      <button
        class="orden-text is-link resend"
        type="button"
        disabled={form.resend.left > 0 || form.busy}
        onclick={() => form.requestCode()}
      >
        {form.resend.words}
      </button>
    </div>
  {:else if !waiting}
    <form
      class="stack rise"
      onsubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <input
        bind:this={field}
        bind:value={form.email}
        class="o-field"
        type="email"
        autocomplete="email"
        placeholder="Email address"
        aria-label="Email address"
        spellcheck="false"
      />
    </form>
  {/if}
  {#if form.error && !signed}
    <p class="o-error" role="alert">{form.error}</p>
  {/if}
</Screen>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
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
  .resend {
    font-size: 14px;
    min-height: 48px;
    padding-inline: var(--space-3);
  }
  .resend:disabled {
    color: var(--muted);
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
