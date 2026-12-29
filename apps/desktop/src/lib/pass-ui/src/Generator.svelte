<script lang="ts">
  import { MEMORABLE_WORDS, RANDOM_LENGTH, SEPARATORS } from '@orden/pass/generate'
  import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs'
  import { CopyButton, Segmented, Select, Setting, Sheet, SwitchSetting } from '../../ui-controls/src/api'
  import { generated, generatorPrefs, MODES, pass, type PassUi, separatorLabel, setRule } from '../../pass-sync/src/api'
  import Act from './Act.svelte'
  import GeneratedText from './GeneratedText.svelte'
  import StrengthMeter from './StrengthMeter.svelte'

  const { ui }: { ui: PassUi } = $props()
  const asked = $derived(ui.asked('generator'))
  const open = $derived(asked !== null)
  const prefs = $derived(generatorPrefs.value)
  const words = $derived(prefs.mode === 'username' ? 'username' : 'memorable')
  const rule = $derived(prefs[words])
  let turn = $state(0)
  let result = $state('')
  $effect(() => {
    if (open && turn >= 0) result = generated(prefs)
  })
  const MODE_NAMES = { random: 'Random', memorable: 'Memorable', username: 'Username' }
  const separators = $derived(SEPARATORS.map((one) => ({ value: one, label: separatorLabel(one) })))
  const usernameSeparators = $derived([{ value: 'none', label: separatorLabel('none') }, ...separators])
  function use() {
    const chosen = asked?.use
    if (!chosen) return
    chosen(result)
    ui.close()
  }
</script>

{#snippet slider(label: string, value: number, range: { min: number; max: number }, set: (next: number) => void)}
  <div class="dial">
    <span class="name">{label}</span>
    <input
      class="orden-slider"
      type="range"
      min={range.min}
      max={range.max}
      step="1"
      {value}
      aria-label={label}
      style:--fill="{((value - range.min) / (range.max - range.min)) * 100}%"
      oninput={(event) => set(Number(event.currentTarget.value))}
    />
    <span class="count">{value}</span>
  </div>
{/snippet}

{#snippet foot()}
  <CopyButton look="button" copy={() => pass.copy(result)} />
  {#if asked?.use}
    <button type="button" class="orden-button use" data-lands onclick={use}>Use</button>
  {/if}
{/snippet}

<Sheet source="pass" {open} title="Generate password" onclose={ui.close} {foot}>
  <div class="pass-form generator">
    <Segmented
      label="Generate password"
      options={MODES.map((mode) => ({ value: mode, label: MODE_NAMES[mode] }))}
      value={prefs.mode}
      onpick={(mode: (typeof MODES)[number]) => generatorPrefs.change((now) => ({ ...now, mode }))}
    />

    <div class="result">
      <GeneratedText text={result} />
      <Act icon={RefreshCw} label="Regenerate" onclick={() => turn++} />
    </div>
    {#if prefs.mode !== 'username'}<StrengthMeter password={result} />{/if}

    <div class="card">
      {#if prefs.mode === 'random'}
        {@const { length, upper, digits, symbols } = prefs.random}
        {@render slider('Characters', length, RANDOM_LENGTH, (next) => setRule('random', { length: next }))}
        <SwitchSetting
          class="pass-row"
          label="Capital letters"
          on={upper}
          onchange={(on: boolean) => setRule('random', { upper: on })}
        />
        <SwitchSetting
          class="pass-row"
          label="Numbers"
          on={digits}
          onchange={(on: boolean) => setRule('random', { digits: on })}
        />
        <SwitchSetting
          class="pass-row"
          label="Symbols"
          on={symbols}
          onchange={(on: boolean) => setRule('random', { symbols: on })}
        />
      {:else}
        {@render slider('Words', rule.words, MEMORABLE_WORDS, (next) => setRule(words, { words: next }))}
        <Setting class="pass-row" label="Separator">
          <Select
            plain
            label="Separator"
            value={rule.separator}
            options={prefs.mode === 'username' ? usernameSeparators : separators}
            onchange={(next: string) => {
              if (next === 'none') setRule('username', { separator: next })
              else setRule(words, { separator: SEPARATORS.find((one) => one === next) ?? 'hyphen' })
            }}
          />
        </Setting>
        <SwitchSetting
          class="pass-row"
          label="Capitalize"
          on={rule.capitalize}
          onchange={(on: boolean) => setRule(words, { capitalize: on })}
        />
        <SwitchSetting
          class="pass-row"
          label="Include numbers"
          on={rule.numbers}
          onchange={(on: boolean) => setRule(words, { numbers: on })}
        />
        {#if prefs.mode === 'username'}
          <SwitchSetting
            class="pass-row"
            label="Letters as numbers"
            on={prefs.username.leet}
            onchange={(on: boolean) => setRule('username', { leet: on })}
          />
        {/if}
      {/if}
    </div>
  </div>
</Sheet>

<style>
  .generator {
    padding: 0 var(--space-2);
  }
  .result {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .result > :global(:first-child) {
    flex: 1;
    min-width: 0;
  }
  .result > :global(.orden-glyph) {
    flex: none;
    color: var(--muted-strong);
  }
  .card {
    overflow: hidden;
  }
  .card > :global(:not(:first-child)) {
    border-top: 1px solid var(--line);
  }
  .dial {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--row-height);
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-row);
    color: var(--text);
  }
  .name {
    flex: none;
    min-width: 6rem;
  }
  .orden-slider {
    flex: 1;
    min-width: 0;
  }
  .count {
    flex: none;
    min-width: 2ch;
    font-variant-numeric: tabular-nums;
    text-align: end;
    color: var(--muted-strong);
  }
  .use {
    margin-inline-start: auto;
  }
</style>
