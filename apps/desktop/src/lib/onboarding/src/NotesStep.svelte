<script lang="ts">
  import { CopyButton } from '../../ui-controls/src/api'
  import { bringing as bring } from './bring'
  import { importPrompt, NOTES_APPS } from './catalog'
  import { Picking } from './picking.svelte'
  import RequestRow from './RequestRow.svelte'
  import Screen from './Screen.svelte'
  import SearchField from './SearchField.svelte'
  import { settleMarkdown, setup } from './setup-state.svelte'
  import Tile from './Tile.svelte'

  const TITLE = 'Bring your notes'
  const pick = new Picking(NOTES_APPS)
  let bringing = $state(false)
  const prompt = $derived(pick.brand ? importPrompt(pick.brand.name) : '')
  async function done() {
    if (bringing) return
    const app = pick.known
    if (app?.bring) {
      bringing = true
      const outcome = await bring()
        .notes(app.bring)
        .finally(() => (bringing = false))
      if (!outcome.picked) return
      setup.tell(outcome.trouble)
    }
    settleMarkdown(app?.id ?? null)
    setup.answer({ notes: app?.id ?? null })
    setup.next('notes')
  }
</script>

{#snippet more()}
  <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"
    ><circle cx="6" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18" cy="12" r="1.8" /></svg
  >
{/snippet}

<Screen
  title={TITLE}
  onback={pick.others ? () => pick.turn(false) : null}
  primary={{
    label: bringing ? 'Importing' : 'Continue',
    disabled: pick.brand === null,
    busy: bringing,
    onclick: () => void done(),
  }}
  quiet={{ label: 'Skip', disabled: bringing, onclick: () => setup.next('notes') }}
>
  {#if !pick.others}
    <div class="o-grid rise" role="radiogroup" aria-label={TITLE}>
      {#each pick.main as one (one.id)}
        <Tile {...one} checked={pick.id === one.id} onpick={pick.take} />
      {/each}
      <Tile name="Other" glyph={more} onpick={() => pick.turn(true)} />
    </div>
  {:else}
    <div class="o-pane pane-in">
      <SearchField of={pick} label={TITLE} />
      <div class="o-scroll">
        <div class="o-grid" role="radiogroup" aria-label={TITLE}>
          {#each pick.found as one (one.id)}
            <Tile {...one} later={one.bring ? '' : 'Not yet'} checked={pick.id === one.id} onpick={pick.take} />
          {/each}
          {#if pick.asked}
            <Tile {...pick.asked} later="Request" checked={pick.id === pick.asked.id} onpick={pick.take} />
          {/if}
        </div>
      </div>
    </div>
  {/if}

  {#if pick.brand && !pick.known?.bring}
    <div class="ask pane-in">
      <div class="o-list">
        <RequestRow {...pick.brand} />
      </div>
      <div class="anyway">
        <div class="anyway-head">
          <span>Here’s how you can import it anyway</span>
          <CopyButton value={prompt} />
        </div>
        <pre class="prompt">{prompt}</pre>
      </div>
    </div>
  {/if}
</Screen>

<style>
  .glyph {
    width: 40px;
    height: 40px;
    fill: var(--muted);
  }
  .ask {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .anyway {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .anyway-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .prompt {
    margin: 0;
    max-height: 150px;
    overflow: auto;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--card);
    border: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
    color: var(--text);
    text-align: start;
  }
</style>
