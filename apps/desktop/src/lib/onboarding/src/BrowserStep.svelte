<script lang="ts">
  import { BROWSERS, type Preset, SETTING_NAMES } from './catalog'
  import { Picking } from './picking.svelte'
  import RequestRow from './RequestRow.svelte'
  import Screen from './Screen.svelte'
  import SearchField from './SearchField.svelte'
  import { applyPreset, currentSettings, settingsIn, setup } from './setup-state.svelte'
  import Tile from './Tile.svelte'

  const TITLE = 'Which browser do you use now?'
  const CUSTOM = 'custom'
  const pick = new Picking(BROWSERS, setup.answers.browser)
  let custom = $state.raw(currentSettings())
  let changed: Preset = {}
  const preset = $derived(pick.known?.preset ?? null)
  function change(to: Preset) {
    changed = { ...changed, ...to }
    custom = { ...custom, ...to }
  }
  function done() {
    applyPreset(pick.id === CUSTOM ? changed : preset)
    leave(pick.choice)
  }
  function leave(browser: string | null) {
    setup.answer({ browser })
    setup.next('browser')
  }
</script>

{#snippet globe()}
  <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"
    ><circle cx="12" cy="12" r="9" /><path
      d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"
    /></svg
  >
{/snippet}

{#snippet sliders()}
  <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"
    ><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg
  >
{/snippet}

<Screen
  title={TITLE}
  onback={pick.others ? () => pick.turn(false) : null}
  primary={{ label: 'Continue', disabled: pick.brand === null && pick.id !== CUSTOM, onclick: done }}
  quiet={{ label: 'Skip', onclick: () => leave(null) }}
>
  {#if !pick.others}
    <div class="o-grid rise" role="radiogroup" aria-label={TITLE}>
      {#each pick.main as one (one.id)}
        <Tile {...one} checked={pick.id === one.id} onpick={pick.take} />
      {/each}
      <Tile name="Other" glyph={globe} onpick={() => pick.turn(true)} />
    </div>
  {:else}
    <div class="o-pane pane-in">
      <SearchField of={pick} label={TITLE} />
      <div class="o-scroll">
        <div class="o-grid" role="radiogroup" aria-label={TITLE}>
          {#each pick.found as one (one.id)}
            <Tile {...one} later={one.preset ? '' : 'Not yet'} checked={pick.id === one.id} onpick={pick.take} />
          {/each}
          {#if pick.asked}
            <Tile {...pick.asked} later="Request" checked={pick.id === pick.asked.id} onpick={pick.take} />
          {/if}
          <Tile id={CUSTOM} name="Custom" glyph={sliders} checked={pick.id === CUSTOM} onpick={pick.take} />
        </div>
      </div>
    </div>
  {/if}

  {#if pick.id === CUSTOM}
    <div class="o-list pane-in">
      {#each settingsIn(custom) as [setting, on] (setting)}
        <button
          class="orden-row o-row"
          type="button"
          role="switch"
          aria-checked={on}
          onclick={() => change({ [setting]: !on })}
        >
          <span>{SETTING_NAMES[setting]}</span>
          <span class="o-toggle" aria-hidden="true"></span>
        </button>
      {/each}
    </div>
  {:else if pick.brand && !preset}
    <div class="o-list pane-in">
      <RequestRow {...pick.brand} />
    </div>
  {/if}

  <div class="settled" aria-live="polite">
    {#each settingsIn(preset) as [setting, on] (setting)}
      <span class="chip">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        {SETTING_NAMES[setting]}
        <kbd>{on ? 'On' : 'Off'}</kbd>
      </span>
    {/each}
  </div>
</Screen>

<style>
  .glyph {
    width: 40px;
    height: 40px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .settled {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    min-height: 66px;
    align-content: flex-start;
    max-width: 560px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--card);
    border: 1px solid var(--line);
    font-size: var(--text-sm);
    color: var(--text);
    animation: pop 0.45s var(--ease-spring) both;
  }
  .chip svg {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .chip kbd {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.85) translateY(4px);
    }
  }
</style>
