<script lang="ts">
  import type { IconNode } from 'lucide'
  import Eye from 'lucide/dist/esm/icons/eye.mjs'
  import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
  import WandSparkles from 'lucide/dist/esm/icons/wand-sparkles.mjs'
  import { DateField } from '../../ui-controls/src/api'
  import Act from './Act.svelte'
  import Glyph from './Glyph.svelte'
  import Shed from './Shed.svelte'
  import StrengthMeter from './StrengthMeter.svelte'

  /* eslint-disable prefer-const, @typescript-eslint/no-useless-default-assignment -- the content is bindable, and a $props() pattern cannot be split */
  let {
    label = $bindable(),
    value = $bindable(),
    kind = 'text',
    icon,
    named = false,
    mono = false,
    big = false,
    invalid = null,
    placeholder = '',
    autofocus = false,
    inputmode,
    oninput,
    onremove,
    ongenerate,
  }: {
    label: string
    value: string
    kind?: 'text' | 'hidden' | 'date' | 'multiline'
    icon?: IconNode
    named?: boolean
    mono?: boolean
    big?: boolean
    invalid?: string | null
    placeholder?: string
    autofocus?: boolean
    inputmode?: 'numeric' | 'email' | 'url' | 'text'
    oninput?: () => void
    onremove?: () => void
    ongenerate?: () => void
  } = $props()
  /* eslint-enable prefer-const, @typescript-eslint/no-useless-default-assignment */
  let shown = $state(false)
  const id = `pass-field-${Math.random().toString(36).slice(2, 8)}`
  function focusOnMount(node: HTMLElement) {
    if (autofocus) node.focus()
  }
</script>

<div class="field orden-edit-row" class:is-invalid={invalid !== null} class:is-tall={kind === 'multiline'}>
  {#if icon}<span class="mark"><Glyph {icon} /></span>{/if}
  <div class="text">
    {#if named}
      <input
        class="pass-label"
        bind:value={label}
        aria-label="Field name"
        placeholder="Field name"
        oninput={() => oninput?.()}
      />
    {:else}
      <label class="pass-label" for={id}>{label}</label>
    {/if}
    {#if kind === 'multiline'}
      <textarea
        {id}
        class="value"
        class:is-mono={mono}
        rows="3"
        bind:value
        {placeholder}
        spellcheck="false"
        oninput={() => oninput?.()}></textarea>
    {:else if kind === 'date'}
      <div class="value">
        <DateField
          form="bare"
          {label}
          {value}
          {placeholder}
          onchange={(next: string) => {
            value = next
            oninput?.()
          }}
        />
      </div>
    {:else}
      <input
        {id}
        class="value"
        class:is-mono={mono || kind === 'hidden'}
        class:is-big={big}
        type={kind === 'hidden' && !shown ? 'password' : 'text'}
        bind:value
        {placeholder}
        use:focusOnMount
        {inputmode}
        autocomplete={ongenerate ? 'new-password' : 'off'}
        spellcheck="false"
        aria-invalid={invalid !== null}
        aria-label={named ? label : undefined}
        oninput={() => oninput?.()}
      />
    {/if}
    {#if ongenerate && value !== ''}<StrengthMeter password={value} />{/if}
    {#if invalid}<span class="wrong" role="alert">{invalid}</span>{/if}
  </div>
  {#if kind === 'hidden'}
    <Act icon={shown ? EyeOff : Eye} label={shown ? 'Hide' : 'Show'} onclick={() => (shown = !shown)} />
  {/if}
  {#if ongenerate}
    <Act icon={WandSparkles} label="Generate password" onclick={ongenerate} />
  {/if}
  {#if onremove}
    <Shed onclick={onremove} />
  {/if}
</div>

<style>
  .field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
  }
  .mark {
    flex: none;
    color: var(--muted);
  }
  .is-tall .mark {
    align-self: flex-start;
    margin-top: 11px;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
  }
  input.pass-label {
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    font-family: var(--font-ui);
  }
  input.pass-label:focus {
    color: var(--text);
  }
  .value {
    width: 100%;
    min-height: 22px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    resize: vertical;
  }
  .value::placeholder,
  .pass-label::placeholder {
    color: var(--muted);
  }
  .value.is-mono {
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }
  .value.is-big {
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
  }
  .is-invalid .pass-label {
    color: var(--danger-word);
  }
  .wrong {
    font-size: var(--text-xs);
    color: var(--danger-word);
  }
  .field > :global(.orden-glyph) {
    color: var(--muted-strong);
  }
</style>
