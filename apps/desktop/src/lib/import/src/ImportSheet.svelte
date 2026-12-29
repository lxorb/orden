<script lang="ts">
  import { dropOver, viewport } from '../../ui-kit/src/api'
  import { droppedFiles, pickFiles, Sheet, SwitchRow } from '../../ui-controls/src/api'
  import { choices } from '../../modes/src/api'
  import { onMac } from './folder-name'
  import { importing } from './importing.svelte'
  import { FORMATS } from './plan'

  let over = $state(false)
  let token = $state('')
  let withDone = $state(false)
  async function readTodoist() {
    const pasted = token
    token = ''
    await importing.todoist(pasted, withDone)
  }
  async function choose() {
    await importing.take(await pickFiles())
  }
  async function drop(event: DragEvent) {
    event.preventDefault()
    over = false
    await importing.take(await droppedFiles(event.dataTransfer))
  }
</script>

<Sheet source="outside" open={importing.open} title="Import files" onclose={() => importing.close()}>
  {#if importing.error}
    <p class="wrong">{importing.error}</p>
  {/if}

  {#if importing.asks === 'pandoc'}
    {#if choices.pandoc}
      <p class="note">Pandoc reads this one, from the file on your disk.</p>
      <button class="orden-button" onclick={() => void importing.readWithPandoc()}> Read it with pandoc </button>
    {:else}
      <p class="note">Only pandoc reads this one, and it is not installed on this machine.</p>
    {/if}
  {:else if importing.asks === 'table'}
    <button class="orden-button" onclick={() => importing.bring('table')}>As a table</button>
    <button class="orden-button is-quiet" onclick={() => importing.bring('notes')}>One note per row</button>
  {:else}
    <button
      class="drop"
      class:over
      class:busy={importing.reading}
      use:dropOver={(event) => {
        event.preventDefault()
        over = true
      }}
      ondragleave={() => (over = false)}
      ondrop={(event) => void drop(event)}
      onclick={() => void choose()}
      disabled={importing.reading}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3v10m0 0 3.5-3.5M12 13 8.5 9.5" />
        <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
      <span class="name">
        {importing.reading ? 'Reading' : viewport.touch ? 'Choose an export' : 'Drop an export here'}
      </span>
      <span class="hint">A zip, a folder, or a file another app wrote</span>
    </button>

    {#if onMac()}
      <div class="card">
        <div class="row">
          <span class="name">{FORMATS['apple-notes'].name}</span>
          <button class="orden-chip" onclick={() => void importing.appleNotes()} disabled={importing.reading}>
            Read them from this Mac
          </button>
        </div>
      </div>
    {/if}

    <div class="card">
      <div class="row">
        <span class="name">{FORMATS.todoist.name}</span>
        <input
          class="field"
          type="password"
          bind:value={token}
          aria-label="API token"
          autocomplete="off"
          spellcheck="false"
          onkeydown={(event) => {
            if (event.key === 'Enter') void readTodoist()
          }}
        />
        <button class="orden-chip" onclick={() => void readTodoist()} disabled={!token.trim() || importing.reading}>
          Read
        </button>
      </div>
      <SwitchRow label="Done tasks too" on={withDone} onchange={(on: boolean) => (withDone = on)} />
    </div>

    <p class="note">
      Apple Journal exports itself: Journal, Settings, Export. Apple Notes has no export, so away from the Mac it is on,
      what to drop is a folder an exporter wrote.
    </p>
  {/if}
</Sheet>

<style>
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    padding: var(--space-6) var(--space-4);
    border: 1px dashed var(--line);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--muted-strong);
    font: inherit;
    text-align: center;
    cursor: pointer;
    transition:
      border-color var(--dur-base) var(--ease-out),
      background var(--dur-base) var(--ease-out);
  }
  .drop svg {
    width: 26px;
    height: 26px;
    fill: none;
    stroke: currentcolor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.75;
  }
  .drop.over {
    border-color: var(--accent);
    border-style: solid;
    background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
  }
  .drop.busy {
    cursor: default;
  }
  .drop:disabled {
    opacity: 0.7;
  }
  @media (hover: hover) {
    .drop:hover:not(:disabled) {
      border-color: var(--line-strong);
      background: var(--surface-3);
    }
  }
</style>
