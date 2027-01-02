<script lang="ts">
  import { deliver } from '../../files-out/src/api'
  import { Segmented, Setting } from '../../ui-controls/src/api'
  import { pass } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import { secret } from './secret'

  const FORMATS = { sealed: 'Encrypted', json: 'JSON', csv: 'CSV' }
  type Format = keyof typeof FORMATS
  let format = $state<Format>('sealed')
  let password = $state('')
  let passphrase = $state('')
  let again = $state('')
  const doing = new Doing()
  let saved = $state('')
  const ready = $derived(password !== '' && (format !== 'sealed' || (passphrase !== '' && passphrase === again)))
  function exported(event: SubmitEvent) {
    event.preventDefault()
    if (!ready) return
    void doing.run(async () => {
      saved = ''
      const made = await pass.exportAll(password, format, format === 'sealed' ? passphrase : undefined)
      if (!made) {
        doing.wrong = 'Wrong password'
        return
      }
      const dot = made.name.lastIndexOf('.')
      const stem = made.name.slice(0, dot)
      const extension = made.name.slice(dot + 1)
      const mime = format === 'csv' ? 'text/csv' : 'application/json'
      const where = await deliver(stem, extension, FORMATS[format], { text: made.text, mime }, undefined)
      if (where) saved = 'Saved'
      password = ''
    }, 'Pass could not be exported.')
  }
</script>

<form class="orden-box" onsubmit={exported}>
  <p class="orden-quiet">Only the vaults you own are exported. A vault shared with you stays with its owner.</p>
  <Setting label="Format">
    <Segmented
      label="Format"
      options={(Object.keys(FORMATS) as Format[]).map((one) => ({ value: one, label: FORMATS[one] }))}
      value={format}
      onpick={(one: Format) => (format = one)}
    />
  </Setting>
  {#if format === 'sealed'}
    <div class="orden-setting">
      <input class="orden-field" {...secret('Passphrase for the file', 'new-password')} bind:value={passphrase} />
    </div>
    <div class="orden-setting">
      <input
        class="orden-field"
        {...secret('Type it again', 'new-password')}
        aria-invalid={again !== '' && again !== passphrase}
        bind:value={again}
      />
    </div>
  {:else}
    <p class="orden-setting warn">This file is not encrypted. Anyone who has it can read every password.</p>
  {/if}
  <div class="orden-setting">
    <input
      class="orden-field"
      {...secret('Pass password', 'current-password')}
      bind:value={password}
      oninput={() => (doing.wrong = '')}
    />
  </div>
  {#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}
  {#if saved}<p class="orden-quiet" role="status">{saved}</p>{/if}
  <div class="orden-acts">
    <button class="orden-button" type="submit" disabled={!ready || doing.busy} aria-busy={doing.busy}>Export</button>
  </div>
</form>

<style>
  .warn {
    background: color-mix(in srgb, var(--callout-warning) 14%, transparent);
    color: var(--text-strong);
  }
</style>
