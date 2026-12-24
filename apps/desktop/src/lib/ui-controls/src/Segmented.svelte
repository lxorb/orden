<script lang="ts" generics="Value">
  import type { Snippet } from 'svelte'
  import { segmented } from '../../ui-kit/src/api'

  const {
    label,
    options,
    value,
    tabs = false,
    named = false,
    tight = false,
    still = false,
    data,
    mark,
    after,
    onpick,
  }: {
    label?: string
    options: readonly { label: string; value: Value; disabled?: boolean; title?: string }[]
    value: Value
    tabs?: boolean
    named?: boolean
    tight?: boolean
    still?: boolean
    data?: `data-${string}`
    mark?: Snippet<[Value]>
    after?: Snippet<[Value]>
    onpick: (value: Value, from: HTMLElement) => void
  } = $props()
  const slides = (node: HTMLElement) => (still ? undefined : segmented(node))
</script>

<div
  class="orden-segmented"
  class:has-names={named}
  class:is-marks={mark}
  class:is-tight={tight}
  role={tabs ? 'tablist' : 'radiogroup'}
  aria-label={label}
  use:slides
>
  {#each options as one (one.value)}
    {@const on = value === one.value}
    <button
      type="button"
      role={tabs ? 'tab' : 'radio'}
      class:on
      aria-checked={tabs ? undefined : on}
      aria-selected={tabs ? on : undefined}
      aria-label={mark && one.label}
      disabled={one.disabled}
      title={mark ? one.label : one.title}
      {...data && { [data]: one.value }}
      onclick={(event) => onpick(one.value, event.currentTarget)}
    >
      {#if mark}
        {@render mark(one.value)}
      {:else if after}
        <span>{one.label}</span>
        {@render after(one.value)}
      {:else}
        {one.label}
      {/if}
    </button>
  {/each}
</div>
