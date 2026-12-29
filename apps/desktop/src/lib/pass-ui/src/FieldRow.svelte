<script lang="ts">
  import Eye from 'lucide/dist/esm/icons/eye.mjs'
  import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
  import { pass } from '../../pass-sync/src/api'
  import { CopyButton } from '../../ui-controls/src/api'
  import Act from './Act.svelte'
  import StrengthMeter from './StrengthMeter.svelte'

  const {
    label,
    value,
    hidden = false,
    sealed = false,
    mono = false,
    strength = false,
    multiline = false,
  }: {
    label: string
    value: string
    hidden?: boolean
    sealed?: boolean
    mono?: boolean
    strength?: boolean
    multiline?: boolean
  } = $props()
  let copier = $state<{ press(): void }>()
  let shown = $state(false)
  const masked = $derived(sealed || (hidden && !shown))
  const dots = $derived('•'.repeat(Math.min(Math.max(value.length, 8), 16)))
</script>

<div class="field" data-field={label} data-sealed={sealed || undefined}>
  {#if sealed}
    <span class="pass-tap" title="Hidden from viewers">
      <span class="pass-label">{label}</span>
      <span class="value is-mono orden-one-line">{dots}</span>
    </span>
  {:else}
    <button class="orden-press pass-tap" type="button" title="Copy {label}" onclick={() => copier?.press()}>
      <span class="pass-label">{label}</span>
      <span
        class="value orden-one-line"
        dir="auto"
        class:is-mono={mono || hidden}
        class:is-multiline={multiline && !masked}
      >
        {masked ? dots : value}
      </span>
    </button>
  {/if}
  {#if hidden && !sealed}
    <Act
      icon={shown ? EyeOff : Eye}
      label={shown ? 'Hide' : 'Show'}
      aria-pressed={shown}
      onclick={() => (shown = !shown)}
    />
  {/if}
  {#if !sealed}
    <CopyButton bind:this={copier} label="Copy {label}" copy={() => pass.copy(value)} />
  {/if}
  {#if strength && !sealed && value !== ''}
    <div class="strength"><StrengthMeter password={value} /></div>
  {/if}
</div>

<style>
  .field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
  }
  .field + :global(.field) {
    border-top: 1px solid var(--line);
  }
  :global(.pass-tap) {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .value {
    font-size: var(--text-row);
    color: var(--text-strong);
    -webkit-user-select: text;
    user-select: text;
  }
  .value.is-mono {
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }
  .value.is-multiline {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .field > :global(.orden-glyph) {
    opacity: 0.7;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .field:hover > :global(.orden-glyph),
  .field > :global(:is(.orden-glyph:focus-visible, .orden-glyph[aria-pressed='true'])) {
    opacity: 1;
  }
  .strength {
    flex-basis: 100%;
    padding: var(--space-1) var(--space-2) 0 0;
  }
</style>
