<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import Setting from './Setting.svelte'

  let {
    label,
    hint,
    mono = false,
    value = $bindable(''),
    ...field
  }: Omit<HTMLInputAttributes, 'class'> & {
    label: string
    hint?: string | undefined
    mono?: boolean
    value?: string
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
    bind:value
  />
</Setting>

<style>
  .mono {
    font-family: var(--font-mono);
  }
</style>
