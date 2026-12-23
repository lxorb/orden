<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'

  const {
    label,
    on,
    onchange,
    ...rest
  }: { label: string; on: boolean; onchange: (on: boolean) => void } & Omit<HTMLButtonAttributes, 'onchange'> = $props()
</script>

<button type="button" role="switch" class="orden-row line" aria-checked={on} {...rest} onclick={() => onchange(!on)}>
  <span>{label}</span>
  <span class="orden-switch" class:on aria-hidden="true"></span>
</button>

<style>
  .line {
    justify-content: space-between;
  }
</style>
