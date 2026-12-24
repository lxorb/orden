<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import Setting from './Setting.svelte'

  const {
    label,
    hint,
    mono = false,
    ontext,
    onset,
    ...field
  }: Omit<HTMLInputAttributes, 'class' | 'oninput' | 'onchange'> & {
    label: string
    hint?: string | undefined
    mono?: boolean
    ontext?: (text: string) => void
    onset?: (text: string, field: HTMLInputElement) => void
  } = $props()
</script>

<Setting as="label" {label} {hint}>
  <input
    class="orden-field is-value"
    class:mono
    aria-label={label}
    spellcheck="false"
    autocomplete="off"
    autocapitalize="off"
    {...field}
    oninput={({ currentTarget }) => ontext?.(currentTarget.value)}
    onchange={({ currentTarget }) => onset?.(currentTarget.value, currentTarget)}
  />
</Setting>

<style>
  .mono {
    font-family: var(--font-mono);
  }
</style>
