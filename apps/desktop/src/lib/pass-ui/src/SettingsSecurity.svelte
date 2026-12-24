<script lang="ts">
  import { pinIn } from '@orden/pass/device'
  import { deviceName } from '../../owner-check/src/api'
  import { Select } from '../../ui-controls/src/api'
  import {
    clearWord,
    CLIPBOARD_CLEAR,
    type ClipboardClear,
    copyField,
    type LockWay,
    pass,
    RELOCK_AFTER,
    type RelockAfter,
    relockWord,
  } from '../../pass-sync/src/api'
  import ChangePassword from './ChangePassword.svelte'
  import { Doing } from './doing.svelte'
  import { downloadRecovery } from './recovery'

  let choosingPin = $state(false)
  let pin = $state('')
  let changing = $state(false)
  let recoveryPassword = $state('')
  let askingRecovery = $state(false)
  let recovery = $state<string | null>(null)
  const NOT_KEPT = 'This device could not keep the key.'
  const doing = new Doing()
  const ways = $derived<{ value: LockWay; label: string }[]>([
    ...(pass.canPin ? [{ value: 'pin' as const, label: 'PIN' }] : []),
    ...(pass.canDevice ? [{ value: 'device' as const, label: deviceName() }] : []),
    { value: 'password', label: 'Pass password' },
  ])
  function useLock(way: LockWay, chosen?: string) {
    void doing.run(async () => {
      if (!(await pass.useLock(way, chosen))) {
        doing.wrong = NOT_KEPT
        return
      }
      choosingPin = false
      pin = ''
    }, NOT_KEPT)
  }
  function chooseWay(way: LockWay) {
    doing.wrong = ''
    choosingPin = way === 'pin'
    if (!choosingPin) useLock(way)
  }
  function keptPin(event: SubmitEvent) {
    event.preventDefault()
    const chosen = pinIn(pin)
    if (chosen === null) doing.wrong = 'A PIN is 4 to 12 digits'
    else useLock('pin', chosen)
  }
  function madeRecovery(event: SubmitEvent) {
    event.preventDefault()
    void doing.run(async () => {
      recovery = await pass.newRecovery(recoveryPassword)
      recoveryPassword = ''
      if (recovery === null) doing.wrong = 'Wrong password'
      else askingRecovery = false
    }, NOT_KEPT)
  }
</script>

<div class="pass-stack">
  <div class="orden-setting row">
    <span class="name">Unlock with</span>
    <Select
      label="Unlock with"
      value={choosingPin ? 'pin' : pass.settings.lock}
      options={ways}
      onchange={(value: string) => chooseWay(value as LockWay)}
    />
  </div>
  {#if choosingPin}
    <form class="orden-setting row" onsubmit={keptPin}>
      <span class="name">New PIN</span>
      <input
        class="orden-field is-value"
        type="password"
        inputmode="numeric"
        autocomplete="off"
        placeholder="New PIN"
        aria-label="New PIN"
        bind:value={pin}
      />
      <button class="orden-chip" type="submit" disabled={doing.busy || pin === ''}>Use PIN</button>
    </form>
    <p class="hint">
      A PIN keeps out someone at this device. It does not stop a program running as you, which could read the seal and
      try every PIN.
    </p>
  {/if}
  <div class="orden-setting row">
    <span class="name">Lock after</span>
    <Select
      label="Lock after"
      value={String(pass.settings.relockAfter)}
      options={RELOCK_AFTER.map((one) => ({ value: String(one), label: relockWord(one) }))}
      onchange={(value: string) => pass.setSetting('relockAfter', Number(value) as RelockAfter)}
    />
  </div>
  <div class="orden-setting row">
    <span class="name">Clear clipboard after</span>
    <Select
      label="Clear clipboard after"
      value={String(pass.settings.clipboardClear)}
      options={CLIPBOARD_CLEAR.map((one) => ({ value: String(one), label: clearWord(one) }))}
      onchange={(value: string) => pass.setSetting('clipboardClear', Number(value) as ClipboardClear)}
    />
  </div>
</div>
{#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}

<h3 class="orden-section">Pass password</h3>
<div class="pass-stack padded">
  {#if changing}
    <ChangePassword ondone={() => (changing = false)} oncancel={() => (changing = false)} />
  {:else}
    <div class="orden-setting">
      <span class="name">It encrypts everything in Pass.</span>
      <button class="orden-chip" type="button" onclick={() => (changing = true)}>Change Pass password</button>
    </div>
    <p class="hint" data-old-secrets>
      The keys inside Pass stay the same, so the old password still opens a copy of Pass somebody kept from before.
    </p>
  {/if}
</div>

<h3 class="orden-section">Recovery key</h3>
<div class="pass-stack padded">
  {#if recovery}
    <output class="code" dir="ltr">{recovery}</output>
    <div class="buttons orden-acts">
      <button class="orden-chip" type="button" onclick={() => recovery && void copyField('Recovery key', recovery)}
        >Copy</button
      >
      <button class="orden-chip" type="button" onclick={() => recovery && downloadRecovery(recovery)}>Download</button>
      <button class="orden-button" type="button" onclick={() => (recovery = null)}>I saved it</button>
    </div>
  {:else if askingRecovery}
    <form class="orden-setting" onsubmit={madeRecovery}>
      <span class="name">Pass password</span>
      <input
        class="orden-field is-value"
        type="password"
        autocomplete="current-password"
        placeholder="Pass password"
        aria-label="Pass password"
        bind:value={recoveryPassword}
      />
      <button class="orden-chip" type="submit" disabled={doing.busy || recoveryPassword === ''}>Make a new key</button>
    </form>
  {:else}
    <div class="orden-setting">
      <span class="name">A new key stops the old one from opening Pass here.</span>
      <button class="orden-chip" type="button" onclick={() => (askingRecovery = true)}>New recovery key</button>
    </div>
    <p class="hint">The old key still opens a copy of Pass somebody kept from before.</p>
  {/if}
</div>

<style>
  .pass-stack.padded {
    padding: var(--space-2) var(--space-3);
  }
  .row {
    padding: var(--space-1) var(--space-3);
  }
  .row + .row {
    border-top: 1px solid var(--line);
  }
  .hint {
    margin: 0;
    padding: 0 var(--space-3) var(--space-2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .orden-section {
    margin: var(--space-3) 0 0;
  }
  .code {
    display: block;
    padding: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--bg);
    font-family: var(--font-mono);
    line-height: 1.6;
    overflow-wrap: anywhere;
    -webkit-user-select: all;
    user-select: all;
  }
  .buttons {
    padding-top: var(--space-2);
  }
</style>
