<script lang="ts">
  import AtSign from 'lucide/dist/esm/icons/at-sign.mjs'
  import { message } from '../../ui-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { type AliasAccount, aliasClient, type AliasOptions, type AliasService, pass } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Glyph from './Glyph.svelte'

  const NAMES: Record<AliasService, string> = { simplelogin: 'SimpleLogin', addy: 'addy.io' }
  let account = $state.raw<AliasAccount | null>(null)
  let read = $state(false)
  let provider = $state<AliasService>('simplelogin')
  let key = $state('')
  const UNREACHED = 'The alias service could not be reached.'
  const doing = new Doing()
  let said = $state<string | null>(null)
  let options = $state.raw<AliasOptions | null>(null)
  const providers = $derived((Object.keys(NAMES) as AliasService[]).map((one) => ({ value: one, label: NAMES[one] })))
  $effect(() => {
    let current = true
    void pass.aliasProvider().then((kept) => {
      if (!current) return
      account = kept
      read = true
    })
    return () => {
      current = false
    }
  })
  $effect(() => {
    const now = account
    options = null
    if (!now) return
    let current = true
    void aliasClient(now.provider, now.key)
      .options()
      .then((found) => {
        if (current) options = found
      })
      .catch((error: unknown) => {
        if (current) doing.wrong = message(error, UNREACHED)
      })
    return () => {
      current = false
    }
  })
  async function test() {
    said = null
    const boxes = await aliasClient(provider, key.trim()).mailboxes()
    said = `Connected. ${String(boxes.length)} mailboxes.`
  }
  async function keep(next: AliasAccount | null) {
    await pass.setAliasProvider(next)
    account = next
  }
  function connect(event: SubmitEvent) {
    event.preventDefault()
    void doing.run(async () => {
      await test()
      await keep({ provider, key: key.trim(), mailbox: null, suffix: null })
      key = ''
    }, UNREACHED)
  }
  function disconnect() {
    said = null
    void doing.run(() => keep(null), UNREACHED)
  }
  function chose(change: Partial<Pick<AliasAccount, 'mailbox' | 'suffix'>>) {
    const now = account
    if (now) void doing.run(() => keep({ ...now, ...change }), UNREACHED)
  }
</script>

{#if read && account}
  <div class="card pass-stack">
    <div class="orden-setting row">
      <span class="mark"><Glyph icon={AtSign} /></span>
      <span class="name">{NAMES[account.provider]}</span>
      <button class="orden-chip" type="button" onclick={disconnect}>Disconnect</button>
    </div>
    {#if options}
      {#if options.mailboxes.length}
        <div class="orden-setting row">
          <span class="name">Default mailbox</span>
          <Select
            label="Default mailbox"
            value={account.mailbox ?? options.mailboxes.find((one) => one.isDefault)?.id ?? ''}
            options={options.mailboxes.map((one) => ({ value: one.id, label: one.email }))}
            onchange={(value: string) => chose({ mailbox: value })}
          />
        </div>
      {/if}
      {#if options.suffixes.length}
        <div class="orden-setting row">
          <span class="name">Default domain</span>
          <Select
            label="Default domain"
            value={options.suffixes.find((one) => one.label === account?.suffix)?.label ??
              options.suffixes[0]?.label ??
              ''}
            options={options.suffixes.map((one) => ({ value: one.label, label: one.label }))}
            onchange={(value: string) => chose({ suffix: value })}
          />
        </div>
      {/if}
    {/if}
  </div>
{:else if read}
  <form class="card pass-stack" onsubmit={connect}>
    <div class="orden-setting row">
      <span class="name">Alias service</span>
      <Select
        label="Alias service"
        value={provider}
        options={providers}
        onchange={(value: string) => (provider = value === 'addy' ? 'addy' : 'simplelogin')}
      />
    </div>
    <div class="key">
      <input
        class="orden-field is-value"
        type="password"
        autocomplete="off"
        placeholder="API key"
        aria-label="API key"
        bind:value={key}
      />
      <button
        class="orden-chip"
        type="button"
        disabled={!key.trim() || doing.busy}
        onclick={() => void doing.run(test, UNREACHED)}>Test connection</button
      >
      <button class="orden-button" type="submit" disabled={!key.trim() || doing.busy}>Connect</button>
    </div>
  </form>
  <p class="pass-quiet">Aliases hide your email address: mail sent to an alias is forwarded to your mailbox.</p>
{/if}
{#if said}<p class="pass-quiet" role="status">{said}</p>{/if}
{#if doing.wrong}<p class="pass-wrong" role="alert">{doing.wrong}</p>{/if}

<style>
  .card {
    margin: 0;
  }
  .card > :global(:not(:first-child)) {
    border-top: 1px solid var(--line);
  }
  .row {
    padding: var(--space-1) var(--space-3);
  }
  .mark {
    display: grid;
    place-items: center;
    color: var(--muted-strong);
  }
  .key {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }
  .key input {
    flex: 1;
    min-width: 0;
  }
</style>
