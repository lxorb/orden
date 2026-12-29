<script lang="ts" generics="Value">
  import type { Snippet } from 'svelte'
  import { segmented } from '../../ui-kit/src/api'

  const {
    label,
    options,
    value,
    tabs = false,
    fit,
    still = false,
    data,
    after,
    onpick,
  }: ({ tabs: true; label?: string } | { tabs?: false; label: string }) & {
    options: readonly { label: string; value: Value; disabled?: boolean; title?: string }[]
    value: Value
    fit?: 'names' | 'tight'
    still?: boolean
    data?: `data-${string}`
    after?: Snippet<[Value]>
    onpick: (value: Value, from: HTMLElement) => void
  } = $props()
  const slides = (node: HTMLElement) => (still ? undefined : segmented(node))
</script>

<div
  class="orden-segmented"
  class:has-names={fit === 'names'}
  class:is-tight={fit === 'tight'}
  role={tabs ? 'tablist' : 'radiogroup'}
  aria-label={label}
  use:slides
>
  {#each options as one (one.value)}
    {@const on = value === one.value}
    <button
      class="orden-press"
      type="button"
      role={tabs ? 'tab' : 'radio'}
      class:on
      aria-checked={tabs ? undefined : on}
      aria-selected={tabs ? on : undefined}
      disabled={one.disabled}
      title={one.title}
      {...data && { [data]: one.value }}
      onclick={(event) => onpick(one.value, event.currentTarget)}
    >
      {#if after}
        <span>{one.label}</span>
        {@render after(one.value)}
      {:else}
        {one.label}
      {/if}
    </button>
  {/each}
</div>
