<script lang="ts" generics="Value">
  import { segmented } from '../../ui-kit/src/api'

  const {
    label,
    options,
    value,
    named = false,
    onpick,
  }: {
    label: string
    options: readonly { label: string; value: Value; disabled?: boolean; title?: string }[]
    value: Value
    named?: boolean
    onpick: (value: Value, from: HTMLElement) => void
  } = $props()
</script>

<div class="orden-segmented" class:has-names={named} role="radiogroup" aria-label={label} use:segmented>
  {#each options as one (one.value)}
    <button
      type="button"
      role="radio"
      class:on={value === one.value}
      aria-checked={value === one.value}
      disabled={one.disabled}
      title={one.title}
      onclick={(event) => onpick(one.value, event.currentTarget)}
    >
      {one.label}
    </button>
  {/each}
</div>
