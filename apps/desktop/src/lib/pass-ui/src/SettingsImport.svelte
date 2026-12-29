<script lang="ts">
  import { guessSource, type Imported, SOURCES, type SourceId } from '@orden/pass/import/index'
  import { message } from '../../ui-kit/src/api'
  import { chooseFiles, Select } from '../../ui-controls/src/api'
  import {
    counted,
    importedFrom,
    isSealed,
    kindsOf,
    MARK_INK,
    markOf,
    mayManage,
    stepsOf,
    pass,
  } from '../../pass-sync/src/api'
  import { secret } from './secret'

  interface Step {
    source: SourceId
    file?: { name: string; bytes?: Uint8Array }
    imported?: Imported
    done?: Awaited<ReturnType<typeof pass.importItems>>
    wrong?: string
    busy?: true
  }
  let step = $state.raw<Step>({ source: 'proton' })
  let asked = $state(false)
  let passphrase = $state('')
  let into = $state('new')
  const shown = $derived(SOURCES.find((one) => one.id === step.source))
  const { file, imported, done, wrong, busy = false } = $derived(step)
  const bringing = $derived(busy && imported !== undefined)
  const sealed = $derived(file?.bytes !== undefined && isSealed(step.source, file.bytes))
  const ready = $derived(imported?.vaults.reduce((sum, one) => sum + one.items.length, 0) ?? 0)
  async function goes(from: Step, work: () => Promise<Step>, refusal: string): Promise<boolean> {
    const mine: Step = { ...from, busy: true }
    step = mine
    const next = await work().catch((error: unknown): Step => ({ ...from, wrong: message(error, refusal) }))
    if (step !== mine) return false
    step = next
    return true
  }
  function pick(source: SourceId) {
    step = { source }
    asked = true
    passphrase = ''
    choose()
  }
  function choose() {
    const accept = shown?.accept.join(',')
    void chooseFiles(accept ? { accept } : {}).then((files) => chosen(files[0]))
  }
  async function chosen(picked: File | undefined) {
    if (!picked) return
    const { name } = picked
    const { source } = step
    const opened = await goes(
      { source, file: { name } },
      async () => {
        const bytes = new Uint8Array(await picked.arrayBuffer())
        const guessed = guessSource(name, new TextDecoder().decode(bytes.slice(0, 4096)))
        return { source: guessed ?? source, file: { name, bytes } }
      },
      'This file could not be read.',
    )
    if (opened && !sealed) await read()
  }
  async function read() {
    const { source } = step
    if (!file?.bytes) return
    const { name, bytes } = file
    const from = { source, file }
    await goes(
      from,
      async () => ({ ...from, imported: await importedFrom(source, name, bytes, passphrase) }),
      'This file could not be read.',
    )
  }
  async function brought() {
    const { source } = step
    if (!file || !imported) return
    await goes(
      { source, file, imported },
      async () => ({ source, done: await pass.importItems(imported, into) }),
      'The items could not be imported.',
    )
  }
</script>

<h3 class="orden-section">Select your password manager</h3>
<div class="sources" role="group" aria-label="Select your password manager">
  {#each SOURCES as one (one.id)}
    {@const mark = markOf(one.id)}
    <button
      type="button"
      class="source"
      class:on={asked && step.source === one.id}
      aria-pressed={asked && step.source === one.id}
      data-source={one.id}
      disabled={bringing}
      onclick={() => pick(one.id)}
    >
      <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="6" fill={mark.fill} />
        <text
          x="12"
          y="12"
          dy="0.36em"
          text-anchor="middle"
          fill={MARK_INK}
          font-size={mark.letters.length > 2 ? 7.5 : mark.letters.length > 1 ? 10 : 13}>{mark.letters}</text
        >
      </svg>
      <span class="words">
        <span class="title">{one.name}</span>
        <span class="kinds orden-one-line">{kindsOf(one)}</span>
      </span>
    </button>
  {/each}
</div>

{#if asked && shown}
  <p class="steps" data-steps>{stepsOf(shown)}</p>
{/if}

<div class="card padded">
  <div class="orden-setting">
    <span class="name">{file?.name ?? 'No file chosen'}</span>
    <button class="orden-chip" type="button" disabled={bringing} onclick={choose}>Choose a file</button>
  </div>
  {#if sealed && !imported}
    <form
      class="orden-setting"
      onsubmit={(event) => {
        event.preventDefault()
        void read()
      }}
    >
      <span class="name">Passphrase</span>
      <input class="orden-field is-value" {...secret('Passphrase', 'off')} bind:value={passphrase} />
      <button class="orden-chip" type="submit" disabled={busy || passphrase === ''}>Open</button>
    </form>
  {/if}
</div>

{#if wrong}<p class="orden-wrong" role="alert">{wrong}</p>{/if}

{#if imported}
  <h3 class="orden-section">Ready to import</h3>
  <div class="card padded preview">
    {#each imported.vaults as vault, index (index)}
      <div class="orden-setting">
        <span class="name">{vault.name}</span>
        <span class="text meta orden-quiet">{counted(vault.items.length, 'item')}</span>
      </div>
    {/each}
    {#if imported.skipped.length}
      <p class="meta orden-quiet">{counted(imported.skipped.length, 'item')} cannot be read</p>
    {/if}
    <div class="orden-setting">
      <span class="name">Into</span>
      <Select
        label="Into"
        value={into}
        options={[
          { value: 'new', label: 'A new vault for each' },
          ...pass.vaults.filter(mayManage).map((one) => ({ value: one.id, label: one.name })),
        ]}
        onchange={(value: string) => (into = value)}
      />
    </div>
    <div class="buttons">
      <button class="orden-button" type="button" disabled={busy || ready === 0} onclick={() => void brought()}>
        Import {counted(ready, 'item')}
      </button>
    </div>
  </div>
{/if}

{#if done}
  <div class="card padded report" role="status">
    <p class="added">{counted(done.added, 'item')} imported</p>
    {#each done.skipped as one, index (index)}
      <p class="meta orden-quiet">{one.title || 'Untitled'}: {one.reason}</p>
    {/each}
  </div>
{/if}

<style>
  .card {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .card.padded {
    padding: var(--space-2) var(--space-3);
  }
  .sources {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: var(--space-2);
  }
  .source {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--text-strong);
    font-family: var(--font-ui);
    text-align: start;
  }
  .source:hover {
    background: var(--surface-hover);
  }
  .source.on {
    border-color: var(--accent);
  }
  .mark {
    flex: none;
    width: 28px;
    height: 28px;
    font-family: var(--font-ui);
    font-weight: 700;
  }
  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title {
    overflow-wrap: anywhere;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
  }
  .kinds {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .steps {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    color: var(--muted-strong);
  }
  .orden-section {
    margin: var(--space-3) 0 0;
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-2);
  }
  .added {
    margin: 0 0 var(--space-1);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
</style>
