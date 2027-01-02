<script lang="ts">
  import { CopyButton } from '../../ui-controls/src/api'
  import { bringing as bring } from './bring'
  import { importPrompt, NOTES_APPS, type NotesApp } from './catalog'
  import { Picking } from './picking.svelte'
  import RequestRow from './RequestRow.svelte'
  import Screen from './Screen.svelte'
  import { settleMarkdown, setup } from './setup-state.svelte'
  import Tiles from './Tiles.svelte'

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
  <Tiles {pick} label={TITLE} other={more} known={(one: NotesApp) => one.bring !== null} />

  {#if pick.brand && !pick.known?.bring}
    <div class="ask pane-in">
      <div class="orden-flush o-list">
        <RequestRow {...pick.brand} />
      </div>
      <div class="anyway">
        <div class="anyway-head">
          <span>Here’s how you can import it anyway</span>
          <CopyButton copy={prompt} look="chip" />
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
    gap: var(--space-3);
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
    padding: var(--space-3) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--card);
    border: 1px solid var(--line);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.55;
    white-space: pre-wrap;
    color: var(--text);
    text-align: start;
  }
</style>
