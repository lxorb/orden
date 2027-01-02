<script lang="ts">
  import { type Browser, BROWSERS, type Preset, SETTING_NAMES } from './catalog'
  import { Picking } from './picking.svelte'
  import RequestRow from './RequestRow.svelte'
  import Screen from './Screen.svelte'
  import { applyPreset, currentSettings, settingsBefore, settingsIn, setup } from './setup-state.svelte'
  import Tile from './Tile.svelte'
  import Tiles from './Tiles.svelte'

  const TITLE = 'Which browser do you use now?'
  const CUSTOM = 'custom'
  const pick = new Picking(BROWSERS, setup.answers.browser)
  let custom = $state.raw(pick.id === CUSTOM ? currentSettings() : settingsBefore())
  const preset = $derived(pick.known?.preset ?? null)
  function leave(browser: string | null, settings: Preset | null) {
    applyPreset(settings)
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
  primary={{
    label: 'Continue',
    disabled: pick.brand === null && pick.id !== CUSTOM,
    onclick: () => leave(pick.choice, pick.id === CUSTOM ? custom : preset),
  }}
  quiet={{ label: 'Skip', onclick: () => leave(null, null) }}
>
  <Tiles {pick} label={TITLE} other={globe} known={(one: Browser) => one.preset !== null}>
    <Tile id={CUSTOM} name="Custom" glyph={sliders} checked={pick.id === CUSTOM} onpick={pick.take} />
  </Tiles>

  {#if pick.id === CUSTOM}
    <div class="orden-flush o-list pane-in">
      {#each settingsIn(custom) as [setting, on] (setting)}
        <button
          class="orden-row o-row"
          type="button"
          role="switch"
          aria-checked={on}
          onclick={() => (custom = { ...custom, [setting]: !on })}
        >
          <span>{SETTING_NAMES[setting]}</span>
          <span class="o-toggle" aria-hidden="true"></span>
        </button>
      {/each}
    </div>
  {:else if pick.brand && !preset}
    <div class="orden-flush o-list pane-in">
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
    gap: var(--space-and-half);
    min-height: 66px;
    align-content: flex-start;
    max-width: 560px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-and-half);
    height: 28px;
    padding: 0 var(--space-3);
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
